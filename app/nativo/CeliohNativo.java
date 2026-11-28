package mx.celioh.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import org.json.JSONObject;

/**
 * Funciones nativas de Celioh. en Android:
 *
 *  - ubicacionSimulada(): ¿la última ubicación viene de una app de GPS falso?
 *    (Android marca esas ubicaciones como «mock»; la web no lo puede saber).
 *
 *  - Actualización en vivo: descargarPaquete() baja la versión nueva de la app
 *    (HTML/CSS/JS) del servidor a una carpeta propia y aplicarPaquete() la usa
 *    desde ese momento, sin reinstalar el APK. Si la versión nueva no arranca
 *    dos veces seguidas (no llama a confirmar()), se regresa sola a la que
 *    venía dentro del APK. Un APK nuevo siempre usa su propia copia.
 *
 * Lo copia scripts/configurar-android.mjs al proyecto y lo registra en MainActivity.
 */
@CapacitorPlugin(name = "CeliohNativo")
public class CeliohNativo extends Plugin {

    /** Nivel de funciones nativas. Un paquete web que pida más no se aplica. */
    public static final int NIVEL = 1;
    private static final String PREFS = "CeliohPaquete";
    private static final int INTENTOS_MAX = 2;

    @Override
    public void load() {
        // Se corre antes de que el WebView lea la carpeta guardada: aquí se puede deshacer
        SharedPreferences p = prefs();
        String activo = p.getString("activo", null);
        if (activo != null && !p.getBoolean("confirmado", false)) {
            int intentos = p.getInt("intentos", 0) + 1;
            if (intentos > INTENTOS_MAX) {
                getContext().getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)
                    .edit().remove(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH).apply();
                p.edit().remove("activo").putString("fallido", activo).putInt("intentos", 0).apply();
            } else {
                p.edit().putInt("intentos", intentos).apply();
            }
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void estado(PluginCall call) {
        SharedPreferences p = prefs();
        JSObject r = new JSObject();
        r.put("nivel", NIVEL);
        r.put("activo", p.getString("activo", null));
        r.put("confirmado", p.getBoolean("confirmado", false));
        r.put("fallido", p.getString("fallido", null));
        call.resolve(r);
    }

    /** La versión activa arrancó bien: ya no se deshace. */
    @PluginMethod
    public void confirmar(PluginCall call) {
        prefs().edit().putBoolean("confirmado", true).putInt("intentos", 0).apply();
        call.resolve();
    }

    @PluginMethod
    public void ubicacionSimulada(PluginCall call) {
        JSObject r = new JSObject();
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            r.put("simulada", JSONObject.NULL);
            call.resolve(r);
            return;
        }
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        Location mejor = null;
        try {
            for (String proveedor : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(proveedor);
                if (l != null && (mejor == null || l.getTime() > mejor.getTime())) mejor = l;
            }
        } catch (SecurityException e) {
            // sin permiso
        }
        if (mejor == null) {
            r.put("simulada", JSONObject.NULL);
        } else {
            boolean mock = Build.VERSION.SDK_INT >= 31 ? mejor.isMock() : mejor.isFromMockProvider();
            r.put("simulada", mock);
            r.put("edad_ms", System.currentTimeMillis() - mejor.getTime());
        }
        call.resolve(r);
    }

    /**
     * { base: "https://…/api/app_paquete.php", version: "1.5.0", archivos: [{ruta, sha256}] }
     * → { ruta: carpeta lista }
     */
    @PluginMethod
    public void descargarPaquete(PluginCall call) {
        String base = call.getString("base");
        String version = call.getString("version");
        JSArray archivos = call.getArray("archivos");
        if (base == null || version == null || archivos == null || !version.matches("^[0-9][0-9A-Za-z.\\-]{0,30}$") || !base.startsWith("https://")) {
            call.reject("Datos de paquete inválidos");
            return;
        }
        new Thread(() -> {
            File raiz = new File(getContext().getFilesDir(), "celioh-web");
            File destino = new File(raiz, version);
            File tmp = new File(raiz, version + ".descargando");
            try {
                borrar(tmp);
                if (!tmp.mkdirs()) throw new Exception("No se pudo crear la carpeta");
                for (int i = 0; i < archivos.length(); i++) {
                    JSONObject a = archivos.getJSONObject(i);
                    String ruta = a.getString("ruta");
                    String sha = a.getString("sha256");
                    if (ruta.contains("..") || ruta.startsWith("/") || !ruta.matches("^[A-Za-z0-9_./\\-]+$")) throw new Exception("Ruta inválida: " + ruta);
                    File f = new File(tmp, ruta);
                    File padre = f.getParentFile();
                    if (padre != null && !padre.exists() && !padre.mkdirs()) throw new Exception("No se pudo crear " + padre);
                    descargar(base + "?f=" + java.net.URLEncoder.encode(ruta, "UTF-8") + "&v=" + version, f, sha);
                }
                borrar(destino);
                if (!tmp.renameTo(destino)) throw new Exception("No se pudo mover el paquete");
                // Limpia versiones viejas (deja la activa y la nueva)
                String activo = prefs().getString("activo", null);
                File[] hijos = raiz.listFiles();
                if (hijos != null) for (File h : hijos) {
                    if (!h.getName().equals(version) && !h.getName().equals(activo)) borrar(h);
                }
                JSObject r = new JSObject();
                r.put("ruta", destino.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                borrar(tmp);
                call.reject("No se pudo descargar la actualización: " + e.getMessage());
            }
        }).start();
    }

    /** Usa la carpeta descargada desde ahora (recarga la app). */
    @PluginMethod
    public void aplicarPaquete(PluginCall call) {
        String ruta = call.getString("ruta");
        String version = call.getString("version");
        File raiz = new File(getContext().getFilesDir(), "celioh-web");
        if (ruta == null || version == null || !new File(ruta).getAbsolutePath().startsWith(raiz.getAbsolutePath()) || !new File(ruta, "index.html").exists()) {
            call.reject("Paquete inválido");
            return;
        }
        prefs().edit().putString("activo", version).putBoolean("confirmado", false).putInt("intentos", 0).remove("fallido").apply();
        getContext().getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)
            .edit().putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, ruta).apply();
        call.resolve();
        getActivity().runOnUiThread(() -> bridge.setServerBasePath(ruta));
    }

    private static void descargar(String url, File destino, String shaEsperado) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(destino)) {
            byte[] buf = new byte[16384];
            int n;
            long total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 20L * 1024 * 1024) throw new Exception("Archivo demasiado grande");
                md.update(buf, 0, n);
                out.write(buf, 0, n);
            }
        } finally {
            c.disconnect();
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format("%02x", b));
        if (!hex.toString().equals(shaEsperado)) throw new Exception("El archivo " + destino.getName() + " llegó incompleto");
    }

    private static void borrar(File f) {
        if (f == null || !f.exists()) return;
        File[] hijos = f.listFiles();
        if (hijos != null) for (File h : hijos) borrar(h);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
