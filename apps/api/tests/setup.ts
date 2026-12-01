import { config } from "dotenv";
import { fileURLToPath } from "node:url";

// Se carga antes que src/env.ts para que .env.test gane sobre .env.
// La ruta se resuelve respecto de este archivo y no del directorio actual,
// para que no dependa de desde dónde se invoque Vitest.
const rutaEnvTest = fileURLToPath(new URL("../.env.test", import.meta.url));
config({ path: rutaEnvTest, override: true, quiet: true });

// Las imágenes públicas de las pruebas viven en memoria: nunca en el disco
// ni en Cloudinary, sin importar qué diga .env.test.
process.env.ALMACENAMIENTO_PUBLICO_TRANSPORTE = "memoria";

// Ninguna prueba llama a la API de Google: los embeddings salen del
// proveedor determinista (un hash del texto, sin red), diga lo que diga
// .env.test, y sin clave. Las pruebas del adaptador de Gemini simulan fetch.
process.env.EMBEDDINGS_PROVEEDOR = "determinista";
// Lectura de documentos: APAGADA en todas las pruebas, como un despliegue sin
// configurar, y nunca hacia Google. Así cada prueba de identidad y de
// certificaciones prueba el flujo manual de siempre. Solo la prueba de la
// lectura (lectura.documentos.test.ts) enciende el lector determinista, sin red.
process.env.LECTURA_PROVEEDOR = "ninguno";
process.env.GEMINI_API_KEY = "";

// PAGOS: NINGUNA PRUEBA PUEDE LLAMAR A FLOW. Flow de producción cobra dinero
// real. Primera barrera: el proveedor es SIEMPRE el simulado (en memoria,
// sin red), diga lo que diga .env.test, y sin credenciales de Flow: aunque
// alguien construyera el adaptador real, no tendría con qué firmar.
process.env.PAGOS_PROVEEDOR = "simulado";
process.env.FLOW_ENTORNO = "sandbox";
process.env.FLOW_API_KEY = "";
process.env.FLOW_SECRET_KEY = "";
process.env.FLOW_PLAN_ID = "";
process.env.PAGOS_SECRETO_URL = "";
process.env.PAGOS_URL_PUBLICA_API = "";

/** ¿Es un host de Flow? flow.cl y cualquier subdominio (www, sandbox...). */
function esHostDeFlow(host: string): boolean {
  const nombre = host.toLowerCase().replace(/\.$/, "");
  return nombre === "flow.cl" || nombre.endsWith(".flow.cl");
}

// Segunda barrera: si algo intentara salir igual hacia Google o hacia
// Flow, falla en el acto, ANTES de abrir la conexión, en vez de gastar
// cuota, depender de la red o, en el caso de Flow, cobrar. Una prueba que
// lo intente falla con este mensaje.
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (entrada, opciones) => {
  const url = entrada instanceof Request ? entrada.url : entrada instanceof URL ? entrada.href : String(entrada);
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  if (esHostDeFlow(host)) {
    return Promise.reject(new Error(`BLOQUEADO: una prueba intentó llamar a Flow (${host}). Las pruebas nunca salen hacia la pasarela de pago.`));
  }
  if (url.includes("googleapis.com")) {
    return Promise.reject(new Error(`Una prueba intentó llamar a Google (${new URL(url).host}).`));
  }
  return fetchOriginal(entrada, opciones);
};

// Guardarraíl: las pruebas borran filas de la base. Si por un .env.test
// ausente o mal configurado apuntaran a la base de desarrollo, se detienen
// antes de tocar nada. En CI la base es un contenedor desechable, así que
// allí la comprobación no aplica.
const urlBaseDatos = process.env.DATABASE_URL ?? "";

if (!process.env.CI && !urlBaseDatos.includes("localcl_test")) {
  throw new Error(
    "Las pruebas deben apuntar a localcl_test. Copia apps/api/.env.test.example a apps/api/.env.test.",
  );
}
