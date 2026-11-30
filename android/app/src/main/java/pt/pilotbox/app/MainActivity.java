package pt.pilotbox.app;

import android.os.Bundle;
import android.util.SparseArray;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * Pilotbox no Android (telemóvel, tablet e Android TV).
 * - Ecrã inteiro, como uma consola.
 * - Lê os comandos (PS4, PS5, Xbox, genéricos) aqui no lado nativo e passa-os à box,
 *   porque dentro de uma app o site nem sempre os consegue ler sozinho.
 */
public class MainActivity extends BridgeActivity {

    /** estado de cada comando: 17 botões (ordem "standard" da web) + 4 eixos */
    private static class PadState {
        final boolean[] b = new boolean[17];
        final float[] a = new float[4];
        String name = "Comando";
    }

    private final SparseArray<PadState> pads = new SparseArray<>();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    private void hideBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    private static boolean isPad(int source) {
        return (source & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
            || (source & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
    }

    /** código Android -> índice de botão "standard" da web */
    private static int webButton(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_BUTTON_A: return 0;
            case KeyEvent.KEYCODE_BUTTON_B: return 1;
            case KeyEvent.KEYCODE_BUTTON_X: return 2;
            case KeyEvent.KEYCODE_BUTTON_Y: return 3;
            case KeyEvent.KEYCODE_BUTTON_L1: return 4;
            case KeyEvent.KEYCODE_BUTTON_R1: return 5;
            case KeyEvent.KEYCODE_BUTTON_L2: return 6;
            case KeyEvent.KEYCODE_BUTTON_R2: return 7;
            case KeyEvent.KEYCODE_BUTTON_SELECT: return 8;
            case KeyEvent.KEYCODE_BUTTON_START: return 9;
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return 10;
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return 11;
            case KeyEvent.KEYCODE_DPAD_UP: return 12;
            case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
            case KeyEvent.KEYCODE_DPAD_LEFT: return 14;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
            case KeyEvent.KEYCODE_BUTTON_MODE: return 16;
            default: return -1;
        }
    }

    private PadState padFor(InputDevice dev) {
        int id = dev == null ? 0 : dev.getId();
        PadState s = pads.get(id);
        if (s == null) {
            s = new PadState();
            if (dev != null) s.name = dev.getName() + (dev.getVendorId() != 0 ? String.format(" (Vendor: %04x Product: %04x)", dev.getVendorId(), dev.getProductId()) : "");
            pads.put(id, s);
        }
        return s;
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (isPad(e.getSource())) {
            int i = webButton(e.getKeyCode());
            if (i >= 0) {
                PadState s = padFor(e.getDevice());
                boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
                if (e.getAction() == KeyEvent.ACTION_DOWN || e.getAction() == KeyEvent.ACTION_UP) {
                    if (s.b[i] != down) {
                        s.b[i] = down;
                        send(e.getDeviceId(), s);
                    }
                }
                return true; // a box trata do botão (o ○ não fecha a app)
            }
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (isPad(e.getSource()) && e.getAction() == MotionEvent.ACTION_MOVE) {
            PadState s = padFor(e.getDevice());
            s.a[0] = e.getAxisValue(MotionEvent.AXIS_X);
            s.a[1] = e.getAxisValue(MotionEvent.AXIS_Y);
            s.a[2] = e.getAxisValue(MotionEvent.AXIS_Z);
            s.a[3] = e.getAxisValue(MotionEvent.AXIS_RZ);
            // cruz em forma de eixo (alguns comandos)
            float hx = e.getAxisValue(MotionEvent.AXIS_HAT_X);
            float hy = e.getAxisValue(MotionEvent.AXIS_HAT_Y);
            s.b[14] = hx < -0.5f;
            s.b[15] = hx > 0.5f;
            s.b[12] = hy < -0.5f;
            s.b[13] = hy > 0.5f;
            // gatilhos analógicos
            float lt = Math.max(e.getAxisValue(MotionEvent.AXIS_LTRIGGER), e.getAxisValue(MotionEvent.AXIS_BRAKE));
            float rt = Math.max(e.getAxisValue(MotionEvent.AXIS_RTRIGGER), e.getAxisValue(MotionEvent.AXIS_GAS));
            if (lt > 0.01f || s.b[6]) s.b[6] = lt > 0.5f;
            if (rt > 0.01f || s.b[7]) s.b[7] = rt > 0.5f;
            send(e.getDeviceId(), s);
            return true;
        }
        return super.dispatchGenericMotionEvent(e);
    }

    private void send(int deviceId, PadState s) {
        if (getBridge() == null) return;
        WebView web = getBridge().getWebView();
        if (web == null) return;
        StringBuilder j = new StringBuilder();
        j.append("{\"id\":").append(deviceId).append(",\"name\":").append(quote(s.name)).append(",\"b\":[");
        for (int i = 0; i < s.b.length; i++) j.append(i > 0 ? "," : "").append(s.b[i] ? 1 : 0);
        j.append("],\"a\":[");
        for (int i = 0; i < s.a.length; i++) j.append(i > 0 ? "," : "").append(String.format(java.util.Locale.US, "%.3f", s.a[i]));
        j.append("]}");
        final String js = "window.__pbPad&&window.__pbPad(" + j + ")";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    private static String quote(String v) {
        return "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
