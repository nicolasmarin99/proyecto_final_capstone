import "dotenv/config";
import { z } from "zod";

const esquema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  // Sin valor por defecto a propósito: un secreto de firma con valor
  // predecible haría falsificables todos los tokens. Si falta, la API no
  // arranca. El mínimo de 32 caracteres evita claves triviales para HS256.
  JWT_SECRET: z.string().min(32, "JWT_SECRET debe tener al menos 32 caracteres."),

  // Base pública de la web. Se usa para armar los enlaces que viajan por
  // correo, así que no puede salir de la petición: un atacante podría enviar
  // una cabecera Host falsa y conseguir que el enlace de recuperación apunte
  // a su propio dominio.
  URL_WEB: z.string().default("http://localhost:5173"),

  // "memoria" no envía nada y guarda lo enviado en una lista: es lo que usan
  // las pruebas. "smtp" apunta al Mailpit de docker-compose. "produccion"
  // entrega de verdad, por la API HTTP del proveedor.
  CORREO_TRANSPORTE: z.enum(["smtp", "memoria", "produccion"]).default("smtp"),
  CORREO_SMTP_HOST: z.string().default("localhost"),
  CORREO_SMTP_PUERTO: z.coerce.number().default(1025),

  // Con transporte "produccion" tiene que ser EXACTAMENTE la dirección que
  // verificaste en el panel del proveedor, o el envío se rechaza.
  CORREO_REMITENTE: z.string().default("LocalCL <no-responder@localcl.cl>"),

  // Clave de la API del proveedor. Vacía por defecto para que desarrollo y
  // pruebas no la necesiten; abajo se exige cuando el transporte es
  // "produccion". Nunca va en el repositorio: se configura en el panel del
  // servicio donde corre la API.
  CORREO_API_CLAVE: z.string().default(""),

  // Dónde se guardan los documentos de identidad. "memoria" los guarda en el
  // proceso y no toca la red: es lo que usan las pruebas y el desarrollo
  // local. "produccion" los sube a Cloudinary como recursos privados.
  ALMACENAMIENTO_TRANSPORTE: z.enum(["memoria", "produccion"]).default("memoria"),

  // Credenciales de Cloudinary. Vacías por defecto, igual que la clave del
  // correo: se exigen abajo solo con ALMACENAMIENTO_TRANSPORTE=produccion.
  CLOUDINARY_CLOUD_NAME: z.string().default(""),
  CLOUDINARY_API_KEY: z.string().default(""),
  CLOUDINARY_API_SECRET: z.string().default(""),

  // Carpeta propia para los documentos de identidad (la cuenta usa carpetas
  // dinámicas: es la carpeta de la biblioteca, no parte del public_id). Así
  // quedan separados del resto de los recursos y se pueden auditar juntos.
  CLOUDINARY_CARPETA_IDENTIDADES: z.string().default("localcl/identidades"),

  // Documentos que respaldan las certificaciones del prestador: privados como
  // la cédula, pero en su propia carpeta, para que no se mezclen al auditar.
  CLOUDINARY_CARPETA_CERTIFICACIONES: z.string().default("localcl/certificaciones"),

  // Fotos de trabajos de los servicios: PÚBLICAS y permanentes, en una
  // carpeta distinta de la de identidades.
  CLOUDINARY_CARPETA_SERVICIOS: z.string().default("localcl/servicios"),

  // Fotos de perfil de cualquier cuenta: públicas, en su propia carpeta.
  CLOUDINARY_CARPETA_PERFILES: z.string().default("localcl/perfiles"),

  // Dónde se guardan esas fotos. Si no se indica, sigue a
  // ALMACENAMIENTO_TRANSPORTE: con "produccion" van a Cloudinary; si no, a una
  // carpeta local ("disco"), para que sobrevivan a un reinicio en
  // desarrollo. "memoria" es para las pruebas (lo fija tests/setup.ts).
  ALMACENAMIENTO_PUBLICO_TRANSPORTE: z.enum(["memoria", "disco", "produccion"]).optional(),
  ALMACENAMIENTO_PUBLICO_CARPETA_LOCAL: z.string().default(".almacenamiento-local/servicios"),

  // Consulta a Have I Been Pwned al elegir contraseña. Se apaga en las pruebas
  // de integración para que no dependan de la red: el comportamiento del
  // módulo se prueba aparte, con fetch simulado.
  REVISAR_CONTRASENAS_FILTRADAS: z
    .enum(["true", "false"])
    .default("true")
    .transform((valor) => valor === "true"),

  // Quién convierte texto en vectores para la búsqueda semántica.
  // "determinista" deriva el vector de un hash del texto, sin red: es lo que
  // usan las pruebas (tests/setup.ts lo fuerza) y el desarrollo sin clave.
  // "gemini" llama a la API de Google; es la que da resultados con sentido.
  EMBEDDINGS_PROVEEDOR: z.enum(["gemini", "determinista"]).default("determinista"),

  // Clave de la API de Gemini. Vacía por defecto, como las demás credenciales:
  // se exige abajo solo con EMBEDDINGS_PROVEEDOR=gemini. Nunca va en el
  // repositorio: se configura en el panel del servicio donde corre la API.
  GEMINI_API_KEY: z.string().default(""),

  EMBEDDINGS_MODELO: z.string().min(1).default("gemini-embedding-001"),

  // Tiene que coincidir con la columna servicios.embedding, que es vector(768).
  // Cambiarla exige una migración (y regenerar todos los vectores): por eso se
  // valida aquí en vez de dejar que la base rechace cada escritura.
  EMBEDDINGS_DIMENSIONES: z.coerce
    .number()
    .refine((valor) => valor === 768, "Debe ser 768: es el tamaño de la columna servicios.embedding.")
    .default(768),

  // Similitud de coseno mínima (0 a 1) para que un resultado entre por
  // significado. Sin umbral, cualquier consulta devuelve «lo menos lejano»,
  // aunque no tenga nada que ver.
  BUSQUEDA_UMBRAL_SIMILITUD: z.coerce
    .number({ error: "BUSQUEDA_UMBRAL_SIMILITUD debe ser un número entre 0 y 1." })
    .min(0, "BUSQUEDA_UMBRAL_SIMILITUD debe ser un número entre 0 y 1.")
    .max(1, "BUSQUEDA_UMBRAL_SIMILITUD debe ser un número entre 0 y 1.")
    .default(0.5),

  // Quién lee los documentos (cédula, certificados, cursos) para precargar la
  // revisión del administrador. La lectura NUNCA aprueba nada: solo sugiere.
  // - "ninguno" (predeterminado): lectura apagada. El panel funciona como
  //   siempre, a mano. Es el valor seguro si nadie configuró nada.
  // - "gemini": envía la imagen del documento a la API de Google.
  // - "determinista": no sale a la red y devuelve datos DE EJEMPLO. Es para
  //   las pruebas (tests/setup.ts lo fuerza) y para ver el panel en
  //   desarrollo; no se acepta en producción (abajo), porque mostraría datos
  //   inventados como si se hubieran leído del documento.
  LECTURA_PROVEEDOR: z.enum(["ninguno", "gemini", "determinista"]).default("ninguno"),

  // Modelo multimodal de Gemini. Estable, acepta imágenes y PDF.
  LECTURA_MODELO: z.string().min(1).default("gemini-3.5-flash-lite"),

  // Confianza (0 a 1) bajo la cual un campo leído se destaca en el panel
  // para que el administrador lo mire con más cuidado.
  LECTURA_UMBRAL_CONFIANZA: z.coerce
    .number({ error: "LECTURA_UMBRAL_CONFIANZA debe ser un número entre 0 y 1." })
    .min(0, "LECTURA_UMBRAL_CONFIANZA debe ser un número entre 0 y 1.")
    .max(1, "LECTURA_UMBRAL_CONFIANZA debe ser un número entre 0 y 1.")
    .default(0.7),

  // ─── Pasarela de pago del plan premium ─────────────────────────────────
  // Quién cobra.
  // - "ninguno" (predeterminado): pago en línea apagado. «Contratar» no se
  //   ofrece y el premium solo lo activa un administrador. Es el valor
  //   seguro si nadie configuró nada.
  // - "flow": cobra con Flow (flow.cl). DINERO REAL con FLOW_ENTORNO=produccion.
  // - "simulado": no sale a la red. Es para las pruebas (tests/setup.ts lo
  //   fuerza) y para ver el flujo en desarrollo. La API se NIEGA A ARRANCAR
  //   con él en producción (abajo): activaría el premium sin cobrar.
  PAGOS_PROVEEDOR: z.enum(["ninguno", "flow", "simulado"]).default("ninguno"),

  // Las variables de pagos se recortan (.trim()): un espacio pegado al final
  // en el panel de Render rompería la URL que se envía a Flow, o la firma de
  // cada petición, y new URL() no lo detecta porque ignora los extremos.
  // Base pública de ESTA API, tal como la ve internet (Flow la llama desde
  // afuera para confirmar los pagos). Con ella se arman las URL que se
  // registran en Flow. No sale de la petición: una cabecera Host falsa no
  // puede desviar los avisos de pago.
  PAGOS_URL_PUBLICA_API: z.string().trim().default(""),

  // Clave con que FIRMAMOS las URL que Flow llama (confirmación y retorno).
  // Flow no firma sus avisos: envía solo un token. Esta firma, en la URL que
  // registramos en Flow, es lo que permite descartar un aviso inventado
  // ANTES de leer su cuerpo. Es propia y no la secretKey de Flow, a
  // propósito: la URL de confirmación queda fija en el plan de Flow (que no
  // se puede editar con suscriptores), y rotar la secretKey no debe romperla.
  // Mínimo 32 caracteres; se exige con PAGOS_PROVEEDOR=flow.
  PAGOS_SECRETO_URL: z.string().trim().default(""),

  // "sandbox" (sandbox.flow.cl, tarjetas de prueba) o "produccion"
  // (www.flow.cl, cobros reales). Las credenciales de uno no sirven en el otro.
  FLOW_ENTORNO: z.enum(["sandbox", "produccion"]).default("sandbox"),

  // Credenciales del comercio en Flow («Mis datos» del panel de Flow).
  // Vacías por defecto: se exigen abajo solo con PAGOS_PROVEEDOR=flow. Nunca
  // van en el repositorio: se configuran en el panel del servicio donde
  // corre la API y en los Secrets de GitHub.
  FLOW_API_KEY: z.string().trim().default(""),
  FLOW_SECRET_KEY: z.string().trim().default(""),

  // Identificador del plan premium CREADO EN FLOW (planId). Su monto en Flow
  // tiene que ser el precio del plan PREMIUM de la tabla planes: cada cobro
  // se contrasta con ese precio y, si no coincide, no se activa nada.
  FLOW_PLAN_ID: z.string().trim().default(""),
})
  // La clave solo es obligatoria cuando se va a usar. Exigirla siempre
  // obligaría a inventar un valor en desarrollo y en CI, y un valor inventado
  // en una variable de credencial es justo lo que después se cuela a
  // producción sin que nadie lo note.
  .superRefine((valores, contexto) => {
    if (valores.ALMACENAMIENTO_TRANSPORTE === "produccion" || valores.ALMACENAMIENTO_PUBLICO_TRANSPORTE === "produccion") {
      for (const clave of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
        if (valores[clave].length === 0) {
          contexto.addIssue({
            code: "custom",
            path: [clave],
            message:
              "Es obligatoria cuando el almacenamiento es de producción. Sin ella la API " +
              "arrancaría y fallaría recién cuando un prestador subiera un archivo.",
          });
        }
      }
    }

    if (valores.EMBEDDINGS_PROVEEDOR === "gemini" && valores.GEMINI_API_KEY.length === 0) {
      contexto.addIssue({
        code: "custom",
        path: ["GEMINI_API_KEY"],
        message:
          "Es obligatoria cuando EMBEDDINGS_PROVEEDOR=gemini. Sin ella cada publicación " +
          "quedaría sin vector y la búsqueda por significado no encontraría nada.",
      });
    }

    if (valores.NODE_ENV === "production" && valores.LECTURA_PROVEEDOR === "determinista") {
      contexto.addIssue({
        code: "custom",
        path: ["LECTURA_PROVEEDOR"],
        message:
          "\"determinista\" devuelve datos de ejemplo y no se acepta en producción: el administrador " +
          "los vería como leídos del documento. Usa \"gemini\" o \"ninguno\".",
      });
    }

    if (valores.EMBEDDINGS_PROVEEDOR !== "gemini" && valores.LECTURA_PROVEEDOR === "gemini" && valores.GEMINI_API_KEY.length === 0) {
      contexto.addIssue({
        code: "custom",
        path: ["GEMINI_API_KEY"],
        message:
          "Es obligatoria cuando LECTURA_PROVEEDOR=gemini. Sin ella toda lectura de " +
          "documentos fallaría (las solicitudes igual se crean y se revisan a mano).",
      });
    }

    // LA BARRERA DE PRODUCCIÓN. Con el proveedor simulado, cualquier
    // «contratar» activaría el premium sin cobrar: la API no arranca.
    if (valores.NODE_ENV === "production" && valores.PAGOS_PROVEEDOR === "simulado") {
      contexto.addIssue({
        code: "custom",
        path: ["PAGOS_PROVEEDOR"],
        message:
          "\"simulado\" no cobra y no se acepta en producción: el premium quedaría gratis. " +
          "Usa \"flow\" o \"ninguno\".",
      });
    }

    if (valores.PAGOS_PROVEEDOR === "flow") {
      for (const clave of ["FLOW_API_KEY", "FLOW_SECRET_KEY", "FLOW_PLAN_ID", "PAGOS_URL_PUBLICA_API"] as const) {
        if (valores[clave].length === 0) {
          contexto.addIssue({
            code: "custom",
            path: [clave],
            message: "Es obligatoria cuando PAGOS_PROVEEDOR=flow. Sin ella no se puede cobrar ni verificar un pago.",
          });
        }
      }
      if (valores.PAGOS_SECRETO_URL.length < 32) {
        contexto.addIssue({
          code: "custom",
          path: ["PAGOS_SECRETO_URL"],
          message: "Es obligatoria con PAGOS_PROVEEDOR=flow y debe tener al menos 32 caracteres: firma las URL de aviso de pago.",
        });
      }
    }

    if (valores.PAGOS_PROVEEDOR !== "ninguno" && valores.PAGOS_URL_PUBLICA_API.length > 0) {
      let url: URL | null = null;
      try {
        url = new URL(valores.PAGOS_URL_PUBLICA_API);
      } catch {
        url = null;
      }
      const local = url !== null && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
      if (!url || (url.protocol !== "https:" && !(local && valores.NODE_ENV !== "production")) || url.search || url.hash) {
        contexto.addIssue({
          code: "custom",
          path: ["PAGOS_URL_PUBLICA_API"],
          message: "Debe ser una URL https sin parámetros (http solo para localhost fuera de producción), p. ej. https://api.ejemplo.cl.",
        });
      }
    }

    // Flow de producción solo desde una API de producción: un desarrollo
    // local con las credenciales reales cobraría de verdad.
    if (valores.PAGOS_PROVEEDOR === "flow" && valores.FLOW_ENTORNO === "produccion" && valores.NODE_ENV !== "production") {
      contexto.addIssue({
        code: "custom",
        path: ["FLOW_ENTORNO"],
        message: "FLOW_ENTORNO=produccion cobra dinero real y solo se acepta con NODE_ENV=production. En desarrollo usa \"sandbox\".",
      });
    }

    if (valores.CORREO_TRANSPORTE === "produccion" && valores.CORREO_API_CLAVE.length === 0) {
      contexto.addIssue({
        code: "custom",
        path: ["CORREO_API_CLAVE"],
        message:
          "Es obligatoria cuando CORREO_TRANSPORTE=produccion. Sin ella la API arrancaría y " +
          "fallaría recién al intentar enviar el primer correo de recuperación.",
      });
    }
  });

const resultado = esquema.safeParse(process.env);

if (!resultado.success) {
  console.error("Configuración inválida:");
  for (const issue of resultado.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = resultado.data;