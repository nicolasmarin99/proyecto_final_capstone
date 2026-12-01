import {
  ESTADOS_CITA,
  type EstadoCita,
  MOTIVOS_OBJECION,
  MOTIVOS_REPORTE_FOTO,
  type MotivoObjecion,
  type MotivoReporte,
  type MotivoReporteFoto,
  type OrdenBusqueda,
} from "@localcl/shared";

export interface DetalleError {
  campo: string;
  mensaje: string;
}

/** Error con la forma que devuelve la API: { error: { codigo, mensaje, detalles } }. */
export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalles: DetalleError[],
  ) {
    super(mensaje);
    this.name = "ErrorApi";
  }

  /** Mensaje de validación asociado a un campo, si la API lo envió. */
  mensajeDe(campo: string): string | undefined {
    return this.detalles.find((detalle) => detalle.campo === campo)?.mensaje;
  }
}

export interface Usuario {
  id: string;
  correo: string;
  nombre: string;
  rol: string;
  /**
   * Opcional a propósito: si la API dejara de enviarlo, es preferible no
   * mostrar nada a acusar de "sin verificar" a quien sí lo está.
   */
  correoVerificado?: boolean;
  /**
   * true: la cuenta no aceptó la versión vigente de los términos. La web la
   * lleva a aceptarlos; la API, mientras tanto, rechaza todo lo demás.
   */
  terminosPendientes?: boolean;
}

/** La versión vigente de los términos y la política de privacidad. */
export interface Terminos {
  version: string;
  vigenteDesde: string;
  /** Texto con «# », «## », «### » y «- » (ver paginas/Terminos.tsx). */
  contenido: string;
}

/**
 * Lo que el registro envía además de los datos de la cuenta. Las casillas
 * van como `true` literal: la API rechaza cualquier otro valor.
 */
export interface AceptacionRegistro {
  aceptaTerminos: true;
  mayorDeEdad: true;
  versionTerminos: string;
}

interface Sesion {
  accessToken: string;
  usuario: Usuario;
}

export interface Region {
  id: number;
  nombre: string;
  /** Posición de norte a sur, para ordenar los grupos del selector. */
  orden: number;
}

export interface Comuna {
  id: number;
  nombre: string;
  region: Region;
}

export interface PerfilPrestador {
  id: string;
  descripcion: string;
  /** En E.164: "+56912345678". */
  telefono: string;
  radioAtencionKm: number;
  comuna: Comuna;
  /** Comunas donde declara atender (distintas de su comuna base). */
  comunasAtencion: Comuna[];
}

export type UnidadPrecio = "POR_SERVICIO" | "POR_HORA" | "POR_DIA" | "POR_METRO_CUADRADO" | "POR_PERSONA";
export type EstadoServicio = "BORRADOR" | "PUBLICADO" | "PAUSADO" | "OCULTO";

export interface Categoria {
  slug: string;
  nombre: string;
}

export interface Precio {
  precioDesde: number | null;
  precioHasta: number | null;
  unidadPrecio: UnidadPrecio | null;
}

/** Imagen como la ve el público: la dirección completa y la miniatura. */
export interface ImagenPublica {
  id: string;
  url: string;
  miniatura: string;
}

export type EstadoImagen = "VISIBLE" | "OCULTA";

/** Foto de perfil vigente de una cuenta. El id sirve para reportarla. */
export type FotoPerfil = ImagenPublica;

/** La foto propia y, si la última la retiró un administrador, el motivo. */
export interface MiFoto {
  foto: FotoPerfil | null;
  retirada: { motivo: string | null; retiradaEn: string } | null;
}

export type RolCuenta = "CLIENTE" | "PRESTADOR" | "ADMINISTRADOR";

export interface ReporteDeFoto {
  id: string;
  motivo: MotivoReporteFoto;
  comentario: string | null;
  enviadoEn: string;
  cuentaConMasDeUnaSemana: boolean;
}

/** Una foto reportada, en el panel. De quien reportó, nada. */
export interface FotoReportada extends FotoPerfil {
  subidaEn: string;
  cuenta: { nombre: string; rol: RolCuenta };
  /** Cuántas fotos de esta cuenta se retiraron antes. */
  retiradasAntes: number;
  personas: number;
  reportes: ReporteDeFoto[];
}

/** Imagen como la ve su dueño: con su posición y, si la moderación la ocultó, el motivo. */
/**
 * Imagen como la ve su dueño (o el administrador). Si la moderación la
 * ocultó, su archivo ya se borró: url y miniatura son null y solo queda el
 * motivo.
 */
export type ImagenPropia =
  | (ImagenPublica & { orden: number; estado: "VISIBLE"; motivoOcultamiento: null })
  | { id: string; url: null; miniatura: null; orden: number; estado: "OCULTA"; motivoOcultamiento: string };

/** Imagen en el panel de moderación, con su servicio y prestador. */
export type ImagenModeracion = ImagenPropia & {
  subidaEn: string;
  /** Visible y sin que un administrador la haya revisado. */
  porRevisar: boolean;
  ocultadaPor: string | null;
  servicio: { id: string; titulo: string; prestador: string };
};

export interface ServicioPropio extends Precio {
  id: string;
  /** Con la categoría «Otros», el nombre del oficio que escribió el prestador. */
  categoriaPersonalizada: string | null;
  titulo: string;
  descripcion: string;
  estado: EstadoServicio;
  categoria: Categoria;
  imagenes: ImagenPropia[];
  /** Si un administrador lo ocultó: el motivo de la decisión y cuándo. Nada sobre reportes. */
  moderacion: { motivo: string; ocultadoEn: string } | null;
  /**
   * Si el público lo ve ahora mismo, según la misma regla que el buscador y
   * la página del servicio (la decide la API, no se calcula acá).
   */
  visiblePublicamente: boolean;
}

export interface RequisitoPendiente {
  codigo: string;
  mensaje: string;
}

export interface ResultadoServicio {
  servicio: ServicioPropio;
  requisitosPendientes: RequisitoPendiente[];
}

export interface DatosServicio extends Precio {
  categoria: string;
  categoriaPersonalizada: string | null;
  titulo: string;
  descripcion: string;
  estado: "PUBLICADO" | "PAUSADO";
}

/** Un curso aprobado, como lo ve el público. Nunca el documento ni el folio. */
export interface CursoPublico {
  nombre: string;
  institucion: string;
  fechaTermino: string | null;
  horas: number | null;
  verificadaEn: string | null;
}

/** Lo que el público ve de una certificación aprobada y vigente. Nunca el documento ni su número. */
export interface CertificacionPublica {
  nombre: string;
  emisor: string;
  verificadaEn: string | null;
  vigenteHasta: string | null;
  /** Contrastada contra el registro del organismo, o revisada a mano por LocalCL. */
  acreditacion: "REGISTRO_OFICIAL" | "REVISADA_POR_LOCALCL";
}

export interface ServicioPublico extends Precio {
  id: string;
  categoriaPersonalizada: string | null;
  titulo: string;
  descripcion: string;
  categoria: Categoria;
  prestador: {
    id: string;
    nombre: string;
    foto: FotoPerfil | null;
    comunas: { id: number; nombre: string; region: string }[];
    /** Tiene al menos una certificación aprobada y vigente: el sello «Prestador con certificaciones». */
    conCertificaciones: boolean;
    certificaciones: CertificacionPublica[];
    /** Cursos aprobados: se muestran aparte y no encienden el sello. */
    cursos: CursoPublico[];
  };
  /** Las valoraciones de ESTE servicio (las de todos están en el perfil del prestador). */
  valoraciones: ResumenValoraciones;
  /** Solo las visibles, en el orden que eligió el prestador. La primera es la portada. */
  imagenes: ImagenPublica[];
}

/** Filtros de la búsqueda pública. Los ausentes no filtran. */
export interface FiltrosBusqueda {
  q?: string;
  categoria?: string;
  comuna?: number;
  precioMax?: number;
  orden?: OrdenBusqueda;
  pagina?: number;
}

/**
 * Por qué apareció un resultado: por las palabras escritas, por su
 * significado (sin compartir palabras con la búsqueda) o por ambas. null en
 * una búsqueda sin texto.
 */
export type CoincidenciaBusqueda = "texto" | "significado" | "ambas";

/** Una tarjeta de resultado. Nunca trae teléfono, correo ni RUT. */
export interface ResultadoBusqueda extends Precio {
  id: string;
  titulo: string;
  categoria: Categoria;
  categoriaPersonalizada: string | null;
  /** Miniatura de la primera imagen visible, o null si no tiene. */
  imagen: string | null;
  prestador: {
    nombre: string;
    /** Hasta tres; si se filtró por comuna, esa va primero. */
    comunas: { id: number; nombre: string }[];
    comunasRestantes: number;
    /** Tiene al menos una certificación aprobada y vigente. */
    conCertificaciones: boolean;
  };
  /** Las valoraciones de este servicio. */
  valoraciones: ResumenCorto;
  coincidencia: CoincidenciaBusqueda | null;
}

/** Un servicio en el perfil público del prestador. */
export interface ServicioDelPrestador extends Precio {
  id: string;
  titulo: string;
  categoria: Categoria;
  categoriaPersonalizada: string | null;
  imagen: string | null;
  /** Las valoraciones de este servicio. */
  valoraciones: ResumenCorto;
}

/** /prestadores/:id: nunca teléfono, correo ni RUT. */
export interface PrestadorPublico {
  id: string;
  nombre: string;
  foto: FotoPerfil | null;
  descripcion: string | null;
  comunas: { id: number; nombre: string; region: string }[];
  conCertificaciones: boolean;
  certificaciones: CertificacionPublica[];
  cursos: CursoPublico[];
  /** General: todos sus servicios juntos. */
  valoraciones: ResumenValoraciones;
  servicios: ServicioDelPrestador[];
}

export interface PaginaBusqueda {
  resultados: ResultadoBusqueda[];
  pagina: number;
  porPagina: number;
  total: number;
  /** Algún resultado entró solo por significado: la web lo explica. */
  incluyeRelacionados: boolean;
  /** Sin resultados: categorías cercanas a lo buscado que sí tienen servicios. */
  sugerencias: Categoria[];
}

/** Resumen de valoraciones: promedio y distribución solo con 3 o más publicadas (lo decide la API). */
export interface ResumenCorto {
  cantidad: number;
  promedio: number | null;
}

export type Estrella = "1" | "2" | "3" | "4" | "5";

export interface ResumenValoraciones extends ResumenCorto {
  distribucion: Record<Estrella, number> | null;
}

/** El servicio que califica una valoración. */
export interface ServicioValorado {
  id: string;
  titulo: string;
}

/** Una valoración pública: del cliente, solo el nombre de pila y su foto. Cada una califica un servicio. */
export interface ValoracionPublica {
  id: string;
  calificacion: number;
  comentario: string | null;
  creadaEn: string;
  editada: boolean;
  servicio: ServicioValorado | null;
  cliente: { nombre: string; foto: FotoPerfil | null };
}

/** De dónde se listan: un servicio (su página) o un prestador (su perfil, todos sus servicios). */
export type FuenteValoraciones = { servicioId: string } | { prestadorId: string };

export interface PaginaValoraciones {
  resumen: ResumenValoraciones;
  valoraciones: ValoracionPublica[];
  pagina: number;
  porPagina: number;
  total: number;
}

export interface ValoracionPropia {
  id: string;
  calificacion: number;
  comentario: string | null;
  estado: "PUBLICADA" | "OCULTA";
  ocultaPorModeracion: boolean;
  creadaEn: string;
  editada: boolean;
}

/**
 * Lo que el cliente necesita para el formulario: su valoración y si puede
 * valorar hoy. Una valoración es definitiva: con una ya publicada, el motivo
 * es YA_VALORADA y no se ofrece nada más.
 */
export interface MiValoracion {
  valoracion: ValoracionPropia | null;
  puedeValorar: boolean;
  motivo: "SIN_CONTACTO" | "PLAZO_VENCIDO" | "YA_VALORADA" | "PROPIO" | null;
  plazoHasta: string | null;
}

/**
 * Un servicio que el cliente registró como contratado. PRIVADO: solo lo ve
 * él. El título y el nombre son los del momento del registro; si la
 * publicación ya no existe, `servicio.id` es null y `disponible` false.
 */
export interface Contratacion {
  id: string;
  /** «AAAA-MM-DD», el día que indicó el cliente. */
  fechaContratacion: string;
  notas: string | null;
  servicio: { id: string | null; titulo: string; disponible: boolean };
  prestador: { nombre: string };
  /** Su valoración de ese servicio, si ya lo valoró. */
  valoracion: { id: string } | null;
}

export interface PaginaContrataciones {
  contrataciones: Contratacion[];
  pagina: number;
  porPagina: number;
  total: number;
}

/** Para la página de un servicio: si puede registrarlo y lo que ya registró de él. */
export interface ContratacionesEnServicio {
  puedeRegistrar: boolean;
  motivo: "PROPIO" | "SIN_CONTACTO" | null;
  contrataciones: Contratacion[];
}

/**
 * Una cita de la agenda, vista desde la parte que es quien tiene la sesión.
 * `inicio` es un instante en UTC (ISO): se muestra en hora de Chile con
 * las funciones de @localcl/shared (textoCitaChile, partesHoraChile).
 */
export interface Cita {
  id: string;
  inicio: string;
  duracionMinutos: number | null;
  estado: EstadoCita;
  nota: string | null;
  miParte: "CLIENTE" | "PRESTADOR";
  propuestaPorMi: boolean;
  puedoResponder: boolean;
  puedoCancelar: boolean;
  otraParte: { nombre: string };
  servicio: { id: string; titulo: string };
  motivoRechazo: string | null;
  cancelacion: { porMi: boolean; en: string; motivo: string } | null;
}

/** Una cita y, si quien mira puede confirmarla, sus otras citas confirmadas que se superponen. */
export interface DetalleCita {
  cita: Cita;
  choques: Cita[];
}

/** Para la página de un servicio: si quien mira puede proponer una cita. */
export interface CitaEnServicio {
  puedeProponer: boolean;
  motivo: "PROPIO" | "SIN_CONTACTO" | "PROPUESTA_ABIERTA" | null;
  propuestaAbierta: Cita | null;
}

/** Alguien que contactó al prestador: con quién puede agendar. */
export interface ContactoAgenda {
  clienteId: string;
  nombre: string;
  servicio: { id: string; titulo: string } | null;
  contactadoEn: string;
}

export interface DatosProponerCita {
  servicioId: string;
  /** Solo cuando propone el prestador: con quién. */
  clienteId?: string;
  /** «AAAA-MM-DD» y «HH:mm», en hora de Chile. */
  fecha: string;
  hora: string;
  duracionMinutos: number | null;
  nota: string | null;
}

/** Un plan para prestadores. El precio y el límite vienen de la API (son datos, no constantes). */
export interface Plan {
  codigo: string;
  nombre: string;
  precioMensual: number;
  /** null: ilimitado. */
  limiteServicios: number | null;
  conDestacados: boolean;
}

export type EstadoSuscripcion = "ACTIVA" | "EN_GRACIA";

/** «Mi plan» del prestador con sesión. */
export interface MiPlan {
  plan: Plan;
  suscripcion: {
    termino: string;
    origen: "MANUAL" | "PASARELA";
    /** EN_GRACIA: falló el cobro de la renovación, pero conserva el plan hasta `termino`. */
    estado: EstadoSuscripcion;
    /** Fin del último período pagado (solo pasarela). */
    pagadoHasta: string | null;
    /** false: no se renovará (la canceló, o se activó a mano). */
    seRenueva: boolean;
  } | null;
  serviciosQueOcupanCupo: number;
  puedeAgregarOtro: boolean;
  planes: Plan[];
  /** Hay pasarela de pago configurada: se puede contratar en línea. */
  pagoEnLinea: boolean;
  /** Hay una contratación esperando que Flow confirme el pago. */
  contratacionPendiente: boolean;
}

/** Un pago recibido, para el panel de administración. */
export interface PagoAdmin {
  id: string;
  ordenExterna: string | null;
  idCobroExterno: string;
  monto: number;
  moneda: string;
  estado: "APROBADO" | "MONTO_NO_COINCIDE";
  periodoInicio: string | null;
  periodoTermino: string | null;
  registradoEn: string;
  prestador: { nombre: string; correo: string };
}

/** Un aviso de pago verificado que no cuadró. */
export interface IncidentePago {
  id: string;
  tipo: "MONTO_NO_COINCIDE" | "SUSCRIPCION_INEXISTENTE" | "SUSCRIPCION_AJENA" | "COBRO_EN_SUSCRIPCION_CERRADA";
  detalle: string;
  registradoEn: string;
}

/** Una suscripción vigente, para el panel de administración. */
export interface SuscripcionAdmin {
  id: string;
  plan: string;
  origen: "MANUAL" | "PASARELA";
  estado: EstadoSuscripcion;
  /** Pasarela con la renovación vigente. */
  seRenueva: boolean;
  inicio: string;
  termino: string;
  venceProntamente: boolean;
  prestador: { id: string; nombre: string; correo: string };
}

/** Una valoración que recibió el prestador, con su objeción y, si se ocultó, el motivo. */
export interface ValoracionRecibida {
  id: string;
  calificacion: number;
  comentario: string | null;
  estado: "PUBLICADA" | "OCULTA";
  creadaEn: string;
  editada: boolean;
  servicio: ServicioValorado | null;
  cliente: { nombre: string };
  objecion: {
    motivo: MotivoObjecion;
    comentario: string | null;
    estado: string;
    enviadaEn: string;
    resolucion: string | null;
    decididaEn: string | null;
  } | null;
  retirada: { motivo: string; en: string } | null;
}

export interface PaginaRecibidas {
  resumen: ResumenValoraciones;
  valoraciones: ValoracionRecibida[];
  pagina: number;
  porPagina: number;
  total: number;
}

export type AccionDecision = "DESESTIMAR" | "OCULTAR_SERVICIO" | "OCULTAR_VALORACION";

/** Una fila de la cola de reportes: un servicio, nunca una persona. */
export interface FilaColaReportes {
  tipo: "SERVICIO";
  servicio: { id: string; titulo: string; estado: string; prestador: string };
  /** Personas distintas que lo reportaron. */
  personas: number;
  reportes: number;
  motivoFrecuente: MotivoReporte;
  prioridad: "ALTA" | "NORMAL";
  primerReporte: string;
  /** Minutos esperando una decisión (solo en pendientes). */
  esperaMinutos: number | null;
  decision: { accion: AccionDecision; motivo: string; decididaEn: string } | null;
}

/** Una valoración objetada por su prestador, en la misma cola. Del cliente, nada. */
export interface CasoValoracion {
  tipo: "VALORACION";
  valoracion: {
    id: string;
    calificacion: number;
    comentario: string | null;
    estado: string;
    editada: boolean;
    prestador: string;
    /** Título del servicio valorado. */
    servicio: string | null;
  };
  objecion: { motivo: MotivoObjecion; comentario: string | null };
  primerReporte: string;
  esperaMinutos: number | null;
  decision: { accion: AccionDecision; motivo: string; decididaEn: string } | null;
}

export type CasoCola = FilaColaReportes | CasoValoracion;

/** Un reporte en el detalle. Sin la identidad de quien lo envió: solo si su cuenta tenía más de una semana. */
export interface ReporteDetalle {
  id: string;
  motivo: MotivoReporte;
  comentario: string | null;
  estado: string;
  enviadoEn: string;
  cuentaConMasDeUnaSemana: boolean;
}

export interface DecisionReporte {
  accion: "DESESTIMAR" | "OCULTAR_SERVICIO";
  motivo: string;
  decididaEn: string;
  administrador: string;
  reportesCerrados: number;
}

export interface DetalleReportes {
  servicio: { id: string; titulo: string; estado: string; categoria: string; prestador: string };
  personas: number;
  reportes: ReporteDetalle[];
  decisiones: DecisionReporte[];
}

export interface DatosPerfilPrestador {
  descripcion: string;
  telefono: string;
  comunaId: number;
  radioAtencionKm: number;
}

export type EstadoVerificacion = "PENDIENTE" | "VERIFICADA" | "RECHAZADA" | "VENCIDA" | "REVOCADA";

export interface EstadoIdentidad {
  estado: EstadoVerificacion;
  motivoRechazo: string | null;
  enviadaEn: string;
  revisadaEn: string | null;
}

export interface MiIdentidad {
  identidad: EstadoIdentidad | null;
  cargasDisponibles: number;
}

export interface IdentidadEnCola extends EstadoIdentidad {
  id: string;
  prestador: { nombre: string; rut: string | null; comuna: string };
}

export interface ColaIdentidades {
  identidades: IdentidadEnCola[];
  pagina: number;
  porPagina: number;
  total: number;
}

/** Un tipo del catálogo del formulario de certificaciones. */
export interface TipoCertificacion {
  codigo: string;
  nombre: string;
  emisor: string;
  requiereVigencia: boolean;
}

/** Una certificación, como la ven su dueño y el administrador. */
export interface Certificacion {
  id: string;
  /** Certificación o curso: se muestran por separado. */
  clase: "CERTIFICACION" | "CURSO";
  tipo: string;
  nombre: string;
  /** En un curso, la institución que lo dictó. */
  emisor: string;
  /** Folio o número; un curso puede no tenerlo. */
  identificador: string | null;
  vigenteHasta: string | null;
  /** Solo cursos. */
  fechaTermino: string | null;
  horas: number | null;
  estado: EstadoVerificacion;
  motivoRechazo: string | null;
  enviadaEn: string;
  revisadaEn: string | null;
}

export interface DatosCertificacion {
  tipo: string;
  identificador: string;
  /** AAAA-MM-DD, o vacío. */
  vigenteHasta: string;
  nombre: string;
  emisor: string;
  /** Solo cursos: AAAA-MM-DD y horas, o vacíos. */
  fechaTermino: string;
  horas: string;
}

export interface CertificacionEnCola extends Certificacion {
  prestador: { id: string; nombre: string; rut: string | null };
}

export interface ColaCertificaciones {
  certificaciones: CertificacionEnCola[];
  pagina: number;
  porPagina: number;
  total: number;
}

export interface ResumenAdmin {
  totalUsuarios: number;
  porRol: Record<string, number>;
}

/** Un campo que la lectura automática leyó del documento. */
export interface CampoLeido {
  campo: "nombre" | "rut" | "titulo" | "institucion" | "fechaEmision" | "fechaVencimiento";
  valor: string;
  /** 0 a 1, declarada por el lector. */
  confianza: number;
  /** Bajo el umbral configurado: se destaca. */
  confianzaBaja: boolean;
}

/** Diferencia entre lo leído del documento y lo declarado en la cuenta. No bloquea: se muestra antes de decidir. */
export interface AlertaLectura {
  campo: "rut" | "nombre";
  mensaje: string;
  declarado: string;
  leido: string;
}

/** Lo que la lectura automática leyó de un documento. Solo sugiere: decide el administrador. */
export interface ExtraccionDocumento {
  tipo: "CEDULA" | "CERTIFICADO" | "CURSO";
  estado: "PENDIENTE" | "EXTRAIDA" | "FALLIDA";
  modelo: string | null;
  campos: CampoLeido[];
  alertas: AlertaLectura[];
}

/** Lo que hizo el administrador con cada campo leído. */
export type RevisionLectura = { campo: CampoLeido["campo"]; resultado: "ACEPTADO" | "CORREGIDO" }[];

const CAMPOS_LEIDOS: readonly string[] = ["nombre", "rut", "titulo", "institucion", "fechaEmision", "fechaVencimiento"];

function esCampoLeido(valor: unknown): valor is CampoLeido["campo"] {
  return typeof valor === "string" && CAMPOS_LEIDOS.includes(valor);
}

function leerExtraccion(valor: unknown): ExtraccionDocumento | null {
  if (!esObjeto(valor)) return null;
  const { tipo, estado } = valor;
  if ((tipo !== "CEDULA" && tipo !== "CERTIFICADO" && tipo !== "CURSO") || (estado !== "PENDIENTE" && estado !== "EXTRAIDA" && estado !== "FALLIDA")) return null;
  return {
    tipo,
    estado,
    modelo: typeof valor.modelo === "string" ? valor.modelo : null,
    campos: leerLista(valor.campos, (campo): CampoLeido | null =>
      esObjeto(campo) && esCampoLeido(campo.campo) && typeof campo.valor === "string" && typeof campo.confianza === "number"
        ? { campo: campo.campo, valor: campo.valor, confianza: campo.confianza, confianzaBaja: campo.confianzaBaja === true }
        : null,
    ),
    alertas: leerLista(valor.alertas, (alerta): AlertaLectura | null =>
      esObjeto(alerta) &&
      (alerta.campo === "rut" || alerta.campo === "nombre") &&
      typeof alerta.mensaje === "string" &&
      typeof alerta.declarado === "string" &&
      typeof alerta.leido === "string"
        ? { campo: alerta.campo, mensaje: alerta.mensaje, declarado: alerta.declarado, leido: alerta.leido }
        : null,
    ),
  };
}

/** Cuánto tiene por revisar un prestador, de cada tipo. */
export interface ConteoPendientes {
  identidad: number;
  certificaciones: number;
  cursos: number;
  reportes: number;
  imagenes: number;
}

/** Un prestador con algo por revisar en el panel de administración. */
export interface PrestadorConPendientes {
  /** Id de su perfil: el filtro `prestador` de cada cola. */
  id: string;
  nombre: string;
  pendientes: ConteoPendientes;
  total: number;
  /** Desde cuándo espera lo más antiguo. */
  esperandoDesde: string;
}

export interface PaginaPendientes {
  prestadores: PrestadorConPendientes[];
  pagina: number;
  porPagina: number;
  /** Prestadores con pendientes, en total. */
  total: number;
}

function leerPrestadorConPendientes(valor: unknown): PrestadorConPendientes | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.nombre !== "string" || !esObjeto(valor.pendientes)) return null;
  const numero = (dato: unknown) => (typeof dato === "number" && dato > 0 ? dato : 0);
  const pendientes = {
    identidad: numero(valor.pendientes.identidad),
    certificaciones: numero(valor.pendientes.certificaciones),
    cursos: numero(valor.pendientes.cursos),
    reportes: numero(valor.pendientes.reportes),
    imagenes: numero(valor.pendientes.imagenes),
  };
  return {
    id: valor.id,
    nombre: valor.nombre,
    pendientes,
    total: pendientes.identidad + pendientes.certificaciones + pendientes.cursos + pendientes.reportes + pendientes.imagenes,
    esperandoDesde: typeof valor.esperandoDesde === "string" ? valor.esperandoDesde : "",
  };
}

interface OpcionesPeticion {
  metodo?: string;
  cuerpo?: unknown;
  /** Para subir archivos. Excluye a `cuerpo`. */
  formulario?: FormData;
  /** Solo las peticiones autenticadas llevan Bearer y reintentan tras un 401. */
  autenticada?: boolean;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null;
}

function leerUsuario(valor: unknown): Usuario | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.correo !== "string" ||
    typeof valor.nombre !== "string" ||
    typeof valor.rol !== "string"
  ) {
    return null;
  }

  return {
    id: valor.id,
    correo: valor.correo,
    nombre: valor.nombre,
    rol: valor.rol,
    correoVerificado:
      typeof valor.correoVerificado === "boolean" ? valor.correoVerificado : undefined,
    terminosPendientes: valor.terminosPendientes === true,
  };
}

function leerSesion(valor: unknown): Sesion | null {
  if (!esObjeto(valor) || typeof valor.accessToken !== "string") {
    return null;
  }

  const usuario = leerUsuario(valor.usuario);

  return usuario ? { accessToken: valor.accessToken, usuario } : null;
}

function leerResumen(valor: unknown): ResumenAdmin | null {
  if (!esObjeto(valor) || !esObjeto(valor.resumen)) {
    return null;
  }

  const { totalUsuarios, porRol } = valor.resumen;

  if (typeof totalUsuarios !== "number" || !esObjeto(porRol)) {
    return null;
  }

  const contadores: Record<string, number> = {};

  for (const [rol, total] of Object.entries(porRol)) {
    if (typeof total === "number") {
      contadores[rol] = total;
    }
  }

  return { totalUsuarios, porRol: contadores };
}

function leerComuna(valor: unknown): Comuna | null {
  if (!esObjeto(valor) || typeof valor.id !== "number" || typeof valor.nombre !== "string") {
    return null;
  }

  const region = valor.region;

  if (
    !esObjeto(region) ||
    typeof region.id !== "number" ||
    typeof region.nombre !== "string" ||
    typeof region.orden !== "number"
  ) {
    return null;
  }

  return {
    id: valor.id,
    nombre: valor.nombre,
    region: { id: region.id, nombre: region.nombre, orden: region.orden },
  };
}

function leerPerfilPrestador(valor: unknown): PerfilPrestador | null {
  if (!esObjeto(valor) || !esObjeto(valor.perfil)) {
    return null;
  }

  const { id, descripcion, telefono, radioAtencionKm, comuna, comunasAtencion } = valor.perfil;
  const comunaLeida = leerComuna(comuna);

  if (
    typeof id !== "string" ||
    typeof descripcion !== "string" ||
    typeof telefono !== "string" ||
    typeof radioAtencionKm !== "number" ||
    !comunaLeida
  ) {
    return null;
  }

  return {
    id,
    descripcion,
    telefono,
    radioAtencionKm,
    comuna: comunaLeida,
    comunasAtencion: leerLista(comunasAtencion, leerComuna),
  };
}

/** Lee una lista descartando los elementos que no tienen la forma esperada. */
function leerLista<T>(valor: unknown, leer: (elemento: unknown) => T | null): T[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((elemento: unknown) => {
    const leido = leer(elemento);
    return leido === null ? [] : [leido];
  });
}

const UNIDADES: readonly string[] = ["POR_SERVICIO", "POR_HORA", "POR_DIA", "POR_METRO_CUADRADO", "POR_PERSONA"];
const ESTADOS_SERVICIO: readonly string[] = ["BORRADOR", "PUBLICADO", "PAUSADO", "OCULTO"];

function esUnidad(valor: unknown): valor is UnidadPrecio {
  return typeof valor === "string" && UNIDADES.includes(valor);
}

function esEstadoServicio(valor: unknown): valor is EstadoServicio {
  return typeof valor === "string" && ESTADOS_SERVICIO.includes(valor);
}

function leerCategoria(valor: unknown): Categoria | null {
  return esObjeto(valor) && typeof valor.slug === "string" && typeof valor.nombre === "string"
    ? { slug: valor.slug, nombre: valor.nombre }
    : null;
}

function leerPrecio(valor: Record<string, unknown>): Precio {
  return {
    precioDesde: typeof valor.precioDesde === "number" ? valor.precioDesde : null,
    precioHasta: typeof valor.precioHasta === "number" ? valor.precioHasta : null,
    unidadPrecio: esUnidad(valor.unidadPrecio) ? valor.unidadPrecio : null,
  };
}

function leerServicioPropio(valor: unknown): ServicioPropio | null {
  if (!esObjeto(valor)) return null;
  const categoria = leerCategoria(valor.categoria);
  const { id, titulo, descripcion, estado } = valor;

  if (
    typeof id !== "string" ||
    typeof titulo !== "string" ||
    typeof descripcion !== "string" ||
    !esEstadoServicio(estado) ||
    !categoria
  ) {
    return null;
  }

  return {
    id,
    titulo,
    descripcion,
    estado,
    categoria,
    categoriaPersonalizada: typeof valor.categoriaPersonalizada === "string" ? valor.categoriaPersonalizada : null,
    ...leerPrecio(valor),
    imagenes: leerLista(valor.imagenes, leerImagenPropia),
    moderacion:
      esObjeto(valor.moderacion) && typeof valor.moderacion.motivo === "string" && typeof valor.moderacion.ocultadoEn === "string"
        ? { motivo: valor.moderacion.motivo, ocultadoEn: valor.moderacion.ocultadoEn }
        : null,
    // Sin el dato, se asume que no se ve: es preferible no ofrecer un enlace que lleve a un 404.
    visiblePublicamente: valor.visiblePublicamente === true,
  };
}

// ─── Reportes ──────────────────────────────────────────────────────────────

const MOTIVOS: readonly string[] = [
  "CONTENIDO_ENGANOSO",
  "IMAGENES_INAPROPIADAS",
  "DATOS_DE_CONTACTO_EN_LA_DESCRIPCION",
  "SERVICIO_ILEGAL_O_PELIGROSO",
  "SUPLANTACION_DE_IDENTIDAD",
  "OTRO",
];

function esMotivo(valor: unknown): valor is MotivoReporte {
  return typeof valor === "string" && MOTIVOS.includes(valor);
}

const MOTIVOS_DE_OBJECION: readonly string[] = MOTIVOS_OBJECION;

function esMotivoObjecion(valor: unknown): valor is MotivoObjecion {
  return typeof valor === "string" && MOTIVOS_DE_OBJECION.includes(valor);
}

function leerResumenCorto(valor: unknown): ResumenCorto {
  if (!esObjeto(valor)) return { cantidad: 0, promedio: null };
  return {
    cantidad: typeof valor.cantidad === "number" ? valor.cantidad : 0,
    promedio: typeof valor.promedio === "number" ? valor.promedio : null,
  };
}

function leerResumenValoraciones(valor: unknown): ResumenValoraciones {
  const corto = leerResumenCorto(valor);
  const distribucion = esObjeto(valor) && esObjeto(valor.distribucion) ? valor.distribucion : null;
  const contar = (estrella: Estrella) => (distribucion && typeof distribucion[estrella] === "number" ? distribucion[estrella] : 0);
  return {
    ...corto,
    distribucion: distribucion ? { "1": contar("1"), "2": contar("2"), "3": contar("3"), "4": contar("4"), "5": contar("5") } : null,
  };
}

function leerValoracionPublica(valor: unknown): ValoracionPublica | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.calificacion !== "number" ||
    typeof valor.creadaEn !== "string" ||
    !esObjeto(valor.cliente) ||
    typeof valor.cliente.nombre !== "string"
  ) {
    return null;
  }
  return {
    id: valor.id,
    calificacion: valor.calificacion,
    comentario: typeof valor.comentario === "string" ? valor.comentario : null,
    creadaEn: valor.creadaEn,
    editada: valor.editada === true,
    servicio: leerServicioValorado(valor.servicio),
    cliente: { nombre: valor.cliente.nombre, foto: leerImagenPublica(valor.cliente.foto) },
  };
}

function leerServicioValorado(valor: unknown): ServicioValorado | null {
  return esObjeto(valor) && typeof valor.id === "string" && typeof valor.titulo === "string" ? { id: valor.id, titulo: valor.titulo } : null;
}

const ESTADOS_DE_CITA: readonly string[] = ESTADOS_CITA;

function esEstadoCita(valor: unknown): valor is EstadoCita {
  return typeof valor === "string" && ESTADOS_DE_CITA.includes(valor);
}

function leerCita(valor: unknown): Cita | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.inicio !== "string" ||
    !esEstadoCita(valor.estado) ||
    !esObjeto(valor.otraParte) ||
    typeof valor.otraParte.nombre !== "string" ||
    !esObjeto(valor.servicio) ||
    typeof valor.servicio.id !== "string" ||
    typeof valor.servicio.titulo !== "string"
  ) {
    return null;
  }
  const cancelacion = valor.cancelacion;
  return {
    id: valor.id,
    inicio: valor.inicio,
    duracionMinutos: typeof valor.duracionMinutos === "number" ? valor.duracionMinutos : null,
    estado: valor.estado,
    nota: typeof valor.nota === "string" ? valor.nota : null,
    miParte: valor.miParte === "PRESTADOR" ? "PRESTADOR" : "CLIENTE",
    propuestaPorMi: valor.propuestaPorMi === true,
    puedoResponder: valor.puedoResponder === true,
    puedoCancelar: valor.puedoCancelar === true,
    otraParte: { nombre: valor.otraParte.nombre },
    servicio: { id: valor.servicio.id, titulo: valor.servicio.titulo },
    motivoRechazo: typeof valor.motivoRechazo === "string" ? valor.motivoRechazo : null,
    cancelacion:
      esObjeto(cancelacion) && typeof cancelacion.en === "string" && typeof cancelacion.motivo === "string"
        ? { porMi: cancelacion.porMi === true, en: cancelacion.en, motivo: cancelacion.motivo }
        : null,
  };
}

function leerDetalleCita(cuerpo: unknown): DetalleCita {
  const cita = esObjeto(cuerpo) ? leerCita(cuerpo.cita) : null;
  if (!esObjeto(cuerpo) || !cita) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
  return { cita, choques: leerLista(cuerpo.choques, leerCita) };
}

function leerContactoAgenda(valor: unknown): ContactoAgenda | null {
  if (!esObjeto(valor) || typeof valor.clienteId !== "string" || typeof valor.nombre !== "string" || typeof valor.contactadoEn !== "string") return null;
  const servicio = esObjeto(valor.servicio) && typeof valor.servicio.id === "string" && typeof valor.servicio.titulo === "string" ? { id: valor.servicio.id, titulo: valor.servicio.titulo } : null;
  return { clienteId: valor.clienteId, nombre: valor.nombre, servicio, contactadoEn: valor.contactadoEn };
}

function leerPlan(valor: unknown): Plan | null {
  if (!esObjeto(valor) || typeof valor.codigo !== "string" || typeof valor.nombre !== "string" || typeof valor.precioMensual !== "number") return null;
  return {
    codigo: valor.codigo,
    nombre: valor.nombre,
    precioMensual: valor.precioMensual,
    limiteServicios: typeof valor.limiteServicios === "number" ? valor.limiteServicios : null,
    conDestacados: valor.conDestacados === true,
  };
}

function leerSuscripcionAdmin(valor: unknown): SuscripcionAdmin | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.plan !== "string" ||
    typeof valor.inicio !== "string" ||
    typeof valor.termino !== "string" ||
    !esObjeto(valor.prestador) ||
    typeof valor.prestador.id !== "string" ||
    typeof valor.prestador.nombre !== "string" ||
    typeof valor.prestador.correo !== "string"
  ) {
    return null;
  }
  return {
    id: valor.id,
    plan: valor.plan,
    origen: valor.origen === "PASARELA" ? "PASARELA" : "MANUAL",
    estado: valor.estado === "EN_GRACIA" ? "EN_GRACIA" : "ACTIVA",
    seRenueva: valor.seRenueva === true,
    inicio: valor.inicio,
    termino: valor.termino,
    venceProntamente: valor.venceProntamente === true,
    prestador: { id: valor.prestador.id, nombre: valor.prestador.nombre, correo: valor.prestador.correo },
  };
}

const TIPOS_INCIDENTE = ["MONTO_NO_COINCIDE", "SUSCRIPCION_INEXISTENTE", "SUSCRIPCION_AJENA", "COBRO_EN_SUSCRIPCION_CERRADA"] as const;

function leerPagoAdmin(valor: unknown): PagoAdmin | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.idCobroExterno !== "string" ||
    typeof valor.monto !== "number" ||
    typeof valor.moneda !== "string" ||
    typeof valor.registradoEn !== "string" ||
    !esObjeto(valor.prestador) ||
    typeof valor.prestador.nombre !== "string" ||
    typeof valor.prestador.correo !== "string"
  ) {
    return null;
  }
  return {
    id: valor.id,
    ordenExterna: typeof valor.ordenExterna === "string" ? valor.ordenExterna : null,
    idCobroExterno: valor.idCobroExterno,
    monto: valor.monto,
    moneda: valor.moneda,
    estado: valor.estado === "APROBADO" ? "APROBADO" : "MONTO_NO_COINCIDE",
    periodoInicio: typeof valor.periodoInicio === "string" ? valor.periodoInicio : null,
    periodoTermino: typeof valor.periodoTermino === "string" ? valor.periodoTermino : null,
    registradoEn: valor.registradoEn,
    prestador: { nombre: valor.prestador.nombre, correo: valor.prestador.correo },
  };
}

function leerIncidentePago(valor: unknown): IncidentePago | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.detalle !== "string" || typeof valor.registradoEn !== "string") return null;
  const tipo = TIPOS_INCIDENTE.find((candidato) => candidato === valor.tipo);
  if (!tipo) return null;
  return { id: valor.id, tipo, detalle: valor.detalle, registradoEn: valor.registradoEn };
}

function leerContratacion(valor: unknown): Contratacion | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.fechaContratacion !== "string" ||
    !esObjeto(valor.servicio) ||
    typeof valor.servicio.titulo !== "string" ||
    !esObjeto(valor.prestador) ||
    typeof valor.prestador.nombre !== "string"
  ) {
    return null;
  }
  const servicioId = typeof valor.servicio.id === "string" ? valor.servicio.id : null;
  return {
    id: valor.id,
    fechaContratacion: valor.fechaContratacion,
    notas: typeof valor.notas === "string" ? valor.notas : null,
    // Sin id no hay página a la que llevar, diga lo que diga «disponible».
    servicio: { id: servicioId, titulo: valor.servicio.titulo, disponible: servicioId !== null && valor.servicio.disponible === true },
    prestador: { nombre: valor.prestador.nombre },
    valoracion: esObjeto(valor.valoracion) && typeof valor.valoracion.id === "string" ? { id: valor.valoracion.id } : null,
  };
}

function leerValoracionPropia(valor: unknown): ValoracionPropia | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.calificacion !== "number" || typeof valor.creadaEn !== "string") return null;
  return {
    id: valor.id,
    calificacion: valor.calificacion,
    comentario: typeof valor.comentario === "string" ? valor.comentario : null,
    estado: valor.estado === "OCULTA" ? "OCULTA" : "PUBLICADA",
    ocultaPorModeracion: valor.ocultaPorModeracion === true,
    creadaEn: valor.creadaEn,
    editada: valor.editada === true,
  };
}

function leerValoracionRecibida(valor: unknown): ValoracionRecibida | null {
  if (
    !esObjeto(valor) ||
    typeof valor.id !== "string" ||
    typeof valor.calificacion !== "number" ||
    typeof valor.creadaEn !== "string" ||
    !esObjeto(valor.cliente) ||
    typeof valor.cliente.nombre !== "string"
  ) {
    return null;
  }
  const objecion = esObjeto(valor.objecion) ? valor.objecion : null;
  const retirada = esObjeto(valor.retirada) ? valor.retirada : null;
  return {
    id: valor.id,
    calificacion: valor.calificacion,
    comentario: typeof valor.comentario === "string" ? valor.comentario : null,
    estado: valor.estado === "OCULTA" ? "OCULTA" : "PUBLICADA",
    creadaEn: valor.creadaEn,
    editada: valor.editada === true,
    servicio: leerServicioValorado(valor.servicio),
    cliente: { nombre: valor.cliente.nombre },
    objecion:
      objecion && esMotivoObjecion(objecion.motivo) && typeof objecion.estado === "string" && typeof objecion.enviadaEn === "string"
        ? {
            motivo: objecion.motivo,
            comentario: typeof objecion.comentario === "string" ? objecion.comentario : null,
            estado: objecion.estado,
            enviadaEn: objecion.enviadaEn,
            resolucion: typeof objecion.resolucion === "string" ? objecion.resolucion : null,
            decididaEn: typeof objecion.decididaEn === "string" ? objecion.decididaEn : null,
          }
        : null,
    retirada: retirada && typeof retirada.motivo === "string" && typeof retirada.en === "string" ? { motivo: retirada.motivo, en: retirada.en } : null,
  };
}

function esAccionDecision(valor: unknown): valor is AccionDecision {
  return valor === "DESESTIMAR" || valor === "OCULTAR_SERVICIO" || valor === "OCULTAR_VALORACION";
}

function leerDecisionCola(valor: unknown): FilaColaReportes["decision"] {
  if (!esObjeto(valor) || !esAccionDecision(valor.accion) || typeof valor.motivo !== "string" || typeof valor.decididaEn !== "string") return null;
  return { accion: valor.accion, motivo: valor.motivo, decididaEn: valor.decididaEn };
}

function leerCasoValoracion(valor: unknown): CasoValoracion | null {
  if (!esObjeto(valor) || !esObjeto(valor.valoracion) || !esObjeto(valor.objecion) || typeof valor.primerReporte !== "string") return null;
  const { id, calificacion, estado, prestador } = valor.valoracion;
  if (typeof id !== "string" || typeof calificacion !== "number" || typeof estado !== "string" || typeof prestador !== "string") return null;
  if (!esMotivoObjecion(valor.objecion.motivo)) return null;
  return {
    tipo: "VALORACION",
    valoracion: {
      id,
      calificacion,
      comentario: typeof valor.valoracion.comentario === "string" ? valor.valoracion.comentario : null,
      estado,
      editada: valor.valoracion.editada === true,
      prestador,
      servicio: typeof valor.valoracion.servicio === "string" ? valor.valoracion.servicio : null,
    },
    objecion: { motivo: valor.objecion.motivo, comentario: typeof valor.objecion.comentario === "string" ? valor.objecion.comentario : null },
    primerReporte: valor.primerReporte,
    esperaMinutos: typeof valor.esperaMinutos === "number" ? valor.esperaMinutos : null,
    decision: leerDecisionCola(valor.decision),
  };
}

function leerCaso(valor: unknown): CasoCola | null {
  return esObjeto(valor) && valor.tipo === "VALORACION" ? leerCasoValoracion(valor) : leerFilaCola(valor);
}

function leerFilaCola(valor: unknown): FilaColaReportes | null {
  if (!esObjeto(valor) || !esObjeto(valor.servicio) || !esMotivo(valor.motivoFrecuente)) return null;
  const { id, titulo, estado, prestador } = valor.servicio;
  if (
    typeof id !== "string" ||
    typeof titulo !== "string" ||
    typeof estado !== "string" ||
    typeof prestador !== "string" ||
    typeof valor.personas !== "number" ||
    typeof valor.reportes !== "number" ||
    typeof valor.primerReporte !== "string"
  ) {
    return null;
  }
  return {
    tipo: "SERVICIO",
    servicio: { id, titulo, estado, prestador },
    personas: valor.personas,
    reportes: valor.reportes,
    motivoFrecuente: valor.motivoFrecuente,
    prioridad: valor.prioridad === "ALTA" ? "ALTA" : "NORMAL",
    primerReporte: valor.primerReporte,
    esperaMinutos: typeof valor.esperaMinutos === "number" ? valor.esperaMinutos : null,
    decision: leerDecisionCola(valor.decision),
  };
}

function leerReporteDetalle(valor: unknown): ReporteDetalle | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || !esMotivo(valor.motivo) || typeof valor.enviadoEn !== "string" || typeof valor.estado !== "string") {
    return null;
  }
  return {
    id: valor.id,
    motivo: valor.motivo,
    comentario: typeof valor.comentario === "string" ? valor.comentario : null,
    estado: valor.estado,
    enviadoEn: valor.enviadoEn,
    cuentaConMasDeUnaSemana: valor.cuentaConMasDeUnaSemana === true,
  };
}

function leerDecision(valor: unknown): DecisionReporte | null {
  if (
    !esObjeto(valor) ||
    (valor.accion !== "DESESTIMAR" && valor.accion !== "OCULTAR_SERVICIO") ||
    typeof valor.motivo !== "string" ||
    typeof valor.decididaEn !== "string" ||
    typeof valor.administrador !== "string"
  ) {
    return null;
  }
  return {
    accion: valor.accion,
    motivo: valor.motivo,
    decididaEn: valor.decididaEn,
    administrador: valor.administrador,
    reportesCerrados: typeof valor.reportesCerrados === "number" ? valor.reportesCerrados : 0,
  };
}

function leerDetalleReportes(valor: unknown): DetalleReportes | null {
  if (!esObjeto(valor) || !esObjeto(valor.servicio) || typeof valor.personas !== "number") return null;
  const { id, titulo, estado, categoria, prestador } = valor.servicio;
  if (typeof id !== "string" || typeof titulo !== "string" || typeof estado !== "string" || typeof categoria !== "string" || typeof prestador !== "string") {
    return null;
  }
  return {
    servicio: { id, titulo, estado, categoria, prestador },
    personas: valor.personas,
    reportes: leerLista(valor.reportes, leerReporteDetalle),
    decisiones: leerLista(valor.decisiones, leerDecision),
  };
}

function leerImagenPublica(valor: unknown): ImagenPublica | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.url !== "string" || typeof valor.miniatura !== "string") {
    return null;
  }
  return { id: valor.id, url: valor.url, miniatura: valor.miniatura };
}

function esMotivoFoto(valor: unknown): valor is MotivoReporteFoto {
  return MOTIVOS_REPORTE_FOTO.some((motivo) => motivo === valor);
}

function esRol(valor: unknown): valor is RolCuenta {
  return valor === "CLIENTE" || valor === "PRESTADOR" || valor === "ADMINISTRADOR";
}

function leerMiFoto(valor: unknown): MiFoto | null {
  if (!esObjeto(valor)) return null;
  const { retirada } = valor;
  return {
    foto: leerImagenPublica(valor.foto),
    retirada:
      esObjeto(retirada) && typeof retirada.retiradaEn === "string"
        ? { motivo: typeof retirada.motivo === "string" ? retirada.motivo : null, retiradaEn: retirada.retiradaEn }
        : null,
  };
}

function leerReporteDeFoto(valor: unknown): ReporteDeFoto | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || !esMotivoFoto(valor.motivo) || typeof valor.enviadoEn !== "string") return null;
  return {
    id: valor.id,
    motivo: valor.motivo,
    comentario: typeof valor.comentario === "string" ? valor.comentario : null,
    enviadoEn: valor.enviadoEn,
    cuentaConMasDeUnaSemana: valor.cuentaConMasDeUnaSemana === true,
  };
}

function leerFotoReportada(valor: unknown): FotoReportada | null {
  const foto = leerImagenPublica(valor);
  if (!foto || !esObjeto(valor) || !esObjeto(valor.cuenta) || typeof valor.subidaEn !== "string") return null;
  const { nombre, rol } = valor.cuenta;
  if (typeof nombre !== "string" || !esRol(rol)) return null;
  return {
    ...foto,
    subidaEn: valor.subidaEn,
    cuenta: { nombre, rol },
    retiradasAntes: typeof valor.retiradasAntes === "number" ? valor.retiradasAntes : 0,
    personas: typeof valor.personas === "number" ? valor.personas : 0,
    reportes: leerLista(valor.reportes, leerReporteDeFoto),
  };
}

function leerImagenPropia(valor: unknown): ImagenPropia | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.orden !== "number") return null;

  if (valor.estado === "OCULTA") {
    return {
      id: valor.id,
      url: null,
      miniatura: null,
      orden: valor.orden,
      estado: "OCULTA",
      motivoOcultamiento: typeof valor.motivoOcultamiento === "string" ? valor.motivoOcultamiento : "",
    };
  }

  const publica = leerImagenPublica(valor);
  if (!publica || valor.estado !== "VISIBLE") return null;
  return { ...publica, orden: valor.orden, estado: "VISIBLE", motivoOcultamiento: null };
}

function leerImagenModeracion(valor: unknown): ImagenModeracion | null {
  const propia = leerImagenPropia(valor);
  if (!propia || !esObjeto(valor) || !esObjeto(valor.servicio) || typeof valor.subidaEn !== "string") return null;
  const { id, titulo, prestador } = valor.servicio;
  if (typeof id !== "string" || typeof titulo !== "string" || typeof prestador !== "string") return null;
  return {
    ...propia,
    subidaEn: valor.subidaEn,
    porRevisar: valor.porRevisar === true,
    ocultadaPor: typeof valor.ocultadaPor === "string" ? valor.ocultadaPor : null,
    servicio: { id, titulo, prestador },
  };
}

function leerRequisito(valor: unknown): RequisitoPendiente | null {
  return esObjeto(valor) && typeof valor.codigo === "string" && typeof valor.mensaje === "string"
    ? { codigo: valor.codigo, mensaje: valor.mensaje }
    : null;
}

function leerResultadoServicio(valor: unknown): ResultadoServicio | null {
  if (!esObjeto(valor)) return null;
  const servicio = leerServicioPropio(valor.servicio);
  return servicio ? { servicio, requisitosPendientes: leerLista(valor.requisitosPendientes, leerRequisito) } : null;
}

function leerCertificacionPublica(valor: unknown): CertificacionPublica | null {
  if (
    !esObjeto(valor) ||
    typeof valor.nombre !== "string" ||
    typeof valor.emisor !== "string" ||
    (valor.acreditacion !== "REGISTRO_OFICIAL" && valor.acreditacion !== "REVISADA_POR_LOCALCL")
  ) {
    return null;
  }

  return {
    nombre: valor.nombre,
    emisor: valor.emisor,
    verificadaEn: typeof valor.verificadaEn === "string" ? valor.verificadaEn : null,
    vigenteHasta: typeof valor.vigenteHasta === "string" ? valor.vigenteHasta : null,
    acreditacion: valor.acreditacion,
  };
}

function leerCursoPublico(valor: unknown): CursoPublico | null {
  if (!esObjeto(valor) || typeof valor.nombre !== "string" || typeof valor.institucion !== "string") return null;

  return {
    nombre: valor.nombre,
    institucion: valor.institucion,
    fechaTermino: typeof valor.fechaTermino === "string" ? valor.fechaTermino : null,
    horas: typeof valor.horas === "number" ? valor.horas : null,
    verificadaEn: typeof valor.verificadaEn === "string" ? valor.verificadaEn : null,
  };
}

function leerComunaPublica(valor: unknown): { id: number; nombre: string; region: string } | null {
  return esObjeto(valor) &&
    typeof valor.id === "number" &&
    typeof valor.nombre === "string" &&
    typeof valor.region === "string"
    ? { id: valor.id, nombre: valor.nombre, region: valor.region }
    : null;
}

function leerServicioPublico(valor: unknown): ServicioPublico | null {
  if (!esObjeto(valor) || !esObjeto(valor.prestador)) return null;
  const categoria = leerCategoria(valor.categoria);
  const { id, titulo, descripcion } = valor;
  const { id: idPrestador, nombre, comunas, conCertificaciones, certificaciones, cursos } = valor.prestador;

  if (
    typeof id !== "string" ||
    typeof titulo !== "string" ||
    typeof descripcion !== "string" ||
    typeof idPrestador !== "string" ||
    typeof nombre !== "string" ||
    !categoria
  ) {
    return null;
  }

  return {
    id,
    titulo,
    descripcion,
    categoria,
    categoriaPersonalizada: typeof valor.categoriaPersonalizada === "string" ? valor.categoriaPersonalizada : null,
    ...leerPrecio(valor),
    imagenes: leerLista(valor.imagenes, leerImagenPublica),
    prestador: {
      id: idPrestador,
      nombre,
      foto: leerImagenPublica(valor.prestador.foto),
      comunas: leerLista(comunas, leerComunaPublica),
      conCertificaciones: conCertificaciones === true,
      certificaciones: leerLista(certificaciones, leerCertificacionPublica),
      cursos: leerLista(cursos, leerCursoPublico),
    },
    valoraciones: leerResumenValoraciones(valor.valoraciones),
  };
}

function leerComunaResumida(valor: unknown): { id: number; nombre: string } | null {
  if (!esObjeto(valor) || typeof valor.id !== "number" || typeof valor.nombre !== "string") return null;
  return { id: valor.id, nombre: valor.nombre };
}

function leerResultadoBusqueda(valor: unknown): ResultadoBusqueda | null {
  if (!esObjeto(valor) || !esObjeto(valor.prestador)) return null;
  const categoria = leerCategoria(valor.categoria);
  const { id, titulo } = valor;
  const { nombre, comunas, comunasRestantes, conCertificaciones } = valor.prestador;

  if (typeof id !== "string" || typeof titulo !== "string" || typeof nombre !== "string" || !categoria) {
    return null;
  }

  return {
    id,
    titulo,
    categoria,
    categoriaPersonalizada: typeof valor.categoriaPersonalizada === "string" ? valor.categoriaPersonalizada : null,
    ...leerPrecio(valor),
    imagen: typeof valor.imagen === "string" ? valor.imagen : null,
    prestador: {
      nombre,
      comunas: leerLista(comunas, leerComunaResumida),
      comunasRestantes: typeof comunasRestantes === "number" ? comunasRestantes : 0,
      conCertificaciones: conCertificaciones === true,
    },
    valoraciones: leerResumenCorto(valor.valoraciones),
    coincidencia:
      valor.coincidencia === "texto" || valor.coincidencia === "significado" || valor.coincidencia === "ambas" ? valor.coincidencia : null,
  };
}

function leerServicioDelPrestador(valor: unknown): ServicioDelPrestador | null {
  if (!esObjeto(valor)) return null;
  const categoria = leerCategoria(valor.categoria);
  if (typeof valor.id !== "string" || typeof valor.titulo !== "string" || !categoria) return null;

  return {
    id: valor.id,
    titulo: valor.titulo,
    categoria,
    categoriaPersonalizada: typeof valor.categoriaPersonalizada === "string" ? valor.categoriaPersonalizada : null,
    ...leerPrecio(valor),
    imagen: typeof valor.imagen === "string" ? valor.imagen : null,
    valoraciones: leerResumenCorto(valor.valoraciones),
  };
}

function leerPrestadorPublico(valor: unknown): PrestadorPublico | null {
  if (!esObjeto(valor) || typeof valor.id !== "string" || typeof valor.nombre !== "string") return null;

  return {
    id: valor.id,
    nombre: valor.nombre,
    foto: leerImagenPublica(valor.foto),
    descripcion: typeof valor.descripcion === "string" ? valor.descripcion : null,
    comunas: leerLista(valor.comunas, leerComunaPublica),
    conCertificaciones: valor.conCertificaciones === true,
    certificaciones: leerLista(valor.certificaciones, leerCertificacionPublica),
    cursos: leerLista(valor.cursos, leerCursoPublico),
    valoraciones: leerResumenValoraciones(valor.valoraciones),
    servicios: leerLista(valor.servicios, leerServicioDelPrestador),
  };
}

function leerTipoCertificacion(valor: unknown): TipoCertificacion | null {
  return esObjeto(valor) &&
    typeof valor.codigo === "string" &&
    typeof valor.nombre === "string" &&
    typeof valor.emisor === "string" &&
    typeof valor.requiereVigencia === "boolean"
    ? { codigo: valor.codigo, nombre: valor.nombre, emisor: valor.emisor, requiereVigencia: valor.requiereVigencia }
    : null;
}

function leerCertificacion(valor: unknown): Certificacion | null {
  if (
    !esObjeto(valor) ||
    !esEstadoVerificacion(valor.estado) ||
    typeof valor.id !== "string" ||
    typeof valor.tipo !== "string" ||
    typeof valor.nombre !== "string" ||
    typeof valor.emisor !== "string" ||
    typeof valor.enviadaEn !== "string"
  ) {
    return null;
  }

  return {
    id: valor.id,
    clase: valor.clase === "CURSO" ? "CURSO" : "CERTIFICACION",
    tipo: valor.tipo,
    nombre: valor.nombre,
    emisor: valor.emisor,
    identificador: typeof valor.identificador === "string" ? valor.identificador : null,
    vigenteHasta: typeof valor.vigenteHasta === "string" ? valor.vigenteHasta : null,
    fechaTermino: typeof valor.fechaTermino === "string" ? valor.fechaTermino : null,
    horas: typeof valor.horas === "number" ? valor.horas : null,
    estado: valor.estado,
    motivoRechazo: typeof valor.motivoRechazo === "string" ? valor.motivoRechazo : null,
    enviadaEn: valor.enviadaEn,
    revisadaEn: typeof valor.revisadaEn === "string" ? valor.revisadaEn : null,
  };
}

function leerCertificacionEnCola(valor: unknown): CertificacionEnCola | null {
  const certificacion = leerCertificacion(valor);
  if (!certificacion || !esObjeto(valor) || !esObjeto(valor.prestador)) return null;
  const { id, nombre, rut } = valor.prestador;
  if (typeof id !== "string" || typeof nombre !== "string") return null;

  return { ...certificacion, prestador: { id, nombre, rut: typeof rut === "string" ? rut : null } };
}

/** Arma la consulta de GET /servicios con solo los filtros presentes. */
export function parametrosBusqueda(filtros: FiltrosBusqueda): URLSearchParams {
  const parametros = new URLSearchParams();
  if (filtros.q?.trim()) parametros.set("q", filtros.q.trim());
  if (filtros.categoria) parametros.set("categoria", filtros.categoria);
  if (filtros.comuna !== undefined) parametros.set("comuna", String(filtros.comuna));
  if (filtros.precioMax !== undefined) parametros.set("precioMax", String(filtros.precioMax));
  // El orden se omite cuando es el predeterminado: «relevancia» con texto y «recientes» sin él.
  const ordenPredeterminado = filtros.q?.trim() ? "relevancia" : "recientes";
  if (filtros.orden && filtros.orden !== ordenPredeterminado) parametros.set("orden", filtros.orden);
  if (filtros.pagina !== undefined && filtros.pagina > 1) parametros.set("pagina", String(filtros.pagina));
  return parametros;
}

const ESTADOS_VERIFICACION: readonly string[] = ["PENDIENTE", "VERIFICADA", "RECHAZADA", "VENCIDA", "REVOCADA"];

function esEstadoVerificacion(valor: unknown): valor is EstadoVerificacion {
  return typeof valor === "string" && ESTADOS_VERIFICACION.includes(valor);
}

function leerEstadoIdentidad(valor: unknown): EstadoIdentidad | null {
  if (!esObjeto(valor) || !esEstadoVerificacion(valor.estado) || typeof valor.enviadaEn !== "string") {
    return null;
  }

  return {
    estado: valor.estado,
    motivoRechazo: typeof valor.motivoRechazo === "string" ? valor.motivoRechazo : null,
    enviadaEn: valor.enviadaEn,
    revisadaEn: typeof valor.revisadaEn === "string" ? valor.revisadaEn : null,
  };
}

function leerIdentidadEnCola(valor: unknown): IdentidadEnCola | null {
  const estado = leerEstadoIdentidad(valor);

  if (!estado || !esObjeto(valor) || typeof valor.id !== "string" || !esObjeto(valor.prestador)) {
    return null;
  }

  const { nombre, rut, comuna } = valor.prestador;

  if (typeof nombre !== "string" || typeof comuna !== "string") {
    return null;
  }

  return { ...estado, id: valor.id, prestador: { nombre, rut: typeof rut === "string" ? rut : null, comuna } };
}

function leerDetalles(valor: unknown): DetalleError[] {
  if (!Array.isArray(valor)) {
    return [];
  }

  return valor.flatMap((entrada: unknown) =>
    esObjeto(entrada) && typeof entrada.campo === "string" && typeof entrada.mensaje === "string"
      ? [{ campo: entrada.campo, mensaje: entrada.mensaje }]
      : [],
  );
}

const MENSAJE_GENERICO = "No fue posible completar la operación. Intenta de nuevo.";

function construirError(estado: number, cuerpo: unknown): ErrorApi {
  if (esObjeto(cuerpo) && esObjeto(cuerpo.error)) {
    const { codigo, mensaje, detalles } = cuerpo.error;

    return new ErrorApi(
      estado,
      typeof codigo === "string" ? codigo : "ERROR_DESCONOCIDO",
      typeof mensaje === "string" ? mensaje : MENSAJE_GENERICO,
      leerDetalles(detalles),
    );
  }

  return new ErrorApi(estado, "ERROR_DESCONOCIDO", MENSAJE_GENERICO, []);
}

export function crearClienteApi() {
  // El token de acceso vive solo en memoria. Nada de localStorage ni
  // sessionStorage: ahí un XSS podría leerlo y además sobreviviría al cierre
  // de la pestaña. Al recargar se recupera la sesión con la cookie httpOnly.
  let tokenAcceso: string | null = null;

  // Promesa del refresco que esté en curso, compartida por todos los que la
  // necesiten. Ver el comentario de refrescar().
  let refrescoEnCurso: Promise<Sesion | null> | null = null;

  /**
   * Canjes de enlace ya iniciados, por token.
   *
   * Un token de verificación sirve una sola vez. StrictMode ejecuta los
   * efectos dos veces en desarrollo, así que sin esto la primera llamada
   * consume el enlace y la segunda recibe "ya usado": la persona termina
   * viendo un error aunque su correo sí quedó confirmado. Compartir la
   * promesa por token hace que las dos ejecuciones vean el mismo resultado.
   */
  const canjesEnCurso = new Map<string, Promise<void>>();

  async function enviar(ruta: string, opciones: OpcionesPeticion, token: string | null) {
    const cabeceras: Record<string, string> = {};

    // Con FormData no se fija Content-Type: el navegador pone
    // "multipart/form-data" junto con el separador (boundary) que eligió.
    if (opciones.cuerpo !== undefined && !opciones.formulario) {
      cabeceras["Content-Type"] = "application/json";
    }

    if (token !== null) {
      cabeceras.Authorization = `Bearer ${token}`;
    }

    return fetch(`/api${ruta}`, {
      method: opciones.metodo ?? "GET",
      headers: cabeceras,
      body: opciones.formulario ?? (opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo)),
      credentials: "include",
    });
  }

  async function leerCuerpo(respuesta: Response): Promise<unknown> {
    if (respuesta.status === 204) {
      return null;
    }

    try {
      return await respuesta.json();
    } catch {
      return null;
    }
  }

  async function ejecutarRefresco(): Promise<Sesion | null> {
    try {
      const respuesta = await enviar("/auth/refrescar", { metodo: "POST" }, null);

      if (!respuesta.ok) {
        tokenAcceso = null;
        return null;
      }

      const sesion = leerSesion(await leerCuerpo(respuesta));
      tokenAcceso = sesion?.accessToken ?? null;

      return sesion;
    } catch {
      // Un fallo de red no debe propagarse como excepción a cada peticion()
      // que estuviera esperando este mismo refresco.
      tokenAcceso = null;
      return null;
    }
  }

  /**
   * CRÍTICO: nunca puede haber dos refrescos en paralelo.
   *
   * La API rota el token de refresco y trata un token ya rotado como señal de
   * robo: al recibirlo dos veces revoca TODAS las sesiones del usuario. Si dos
   * peticiones recibieran 401 a la vez y cada una refrescara por su cuenta,
   * enviarían la misma cookie dos veces y cerrarían la sesión sin que nadie
   * atacara nada.
   *
   * Por eso la primera llamada crea la promesa y las demás se cuelgan de ella.
   * Esto también cubre el doble efecto de StrictMode en desarrollo.
   */
  function refrescar(): Promise<Sesion | null> {
    refrescoEnCurso ??= ejecutarRefresco().finally(() => {
      refrescoEnCurso = null;
    });

    return refrescoEnCurso;
  }

  async function peticion(ruta: string, opciones: OpcionesPeticion = {}): Promise<unknown> {
    const autenticada = opciones.autenticada ?? false;
    let respuesta = await enviar(ruta, opciones, autenticada ? tokenAcceso : null);

    // Un único reintento: si el token de acceso venció, se refresca una vez y
    // se repite la petición. No hay bucle, así que un 401 persistente falla.
    if (autenticada && respuesta.status === 401) {
      const sesion = await refrescar();

      if (sesion) {
        respuesta = await enviar(ruta, opciones, sesion.accessToken);
      }
    }

    const cuerpo = await leerCuerpo(respuesta);

    if (!respuesta.ok) {
      throw construirError(respuesta.status, cuerpo);
    }

    return cuerpo;
  }

  return {
    async registrar(datos: { nombre: string; correo: string; contrasena: string } & AceptacionRegistro): Promise<void> {
      await peticion("/auth/registro", { metodo: "POST", cuerpo: datos });
    },

    async registrarPrestador(
      datos: {
        nombre: string;
        correo: string;
        contrasena: string;
        rut: string;
      } & AceptacionRegistro,
    ): Promise<void> {
      await peticion("/auth/registro-prestador", { metodo: "POST", cuerpo: datos });
    },

    /** La versión vigente de los términos y la política de privacidad. Pública. */
    async obtenerTerminosVigentes(): Promise<Terminos> {
      const cuerpo = await peticion("/terminos/vigente");
      const terminos = esObjeto(cuerpo) && esObjeto(cuerpo.terminos) ? cuerpo.terminos : null;
      if (!terminos || typeof terminos.version !== "string" || typeof terminos.contenido !== "string" || typeof terminos.vigenteDesde !== "string") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return { version: terminos.version, vigenteDesde: terminos.vigenteDesde, contenido: terminos.contenido };
    },

    /** La cuenta con sesión acepta esa versión (la que tuvo en pantalla). */
    async aceptarTerminos(versionTerminos: string): Promise<void> {
      await peticion("/terminos/aceptar", { metodo: "POST", cuerpo: { aceptaTerminos: true, versionTerminos }, autenticada: true });
    },

    async verificarCorreo(token: string): Promise<void> {
      let enCurso = canjesEnCurso.get(token);

      if (!enCurso) {
        // No se limpia al terminar, a diferencia del refresco: el token quedó
        // gastado, así que repetir la petición solo produciría un error.
        enCurso = peticion("/auth/verificar-correo", {
          metodo: "POST",
          cuerpo: { token },
        }).then(() => undefined);

        canjesEnCurso.set(token, enCurso);
      }

      return enCurso;
    },

    async reenviarVerificacion(correo: string): Promise<void> {
      await peticion("/auth/reenviar-verificacion", { metodo: "POST", cuerpo: { correo } });
    },

    async solicitarRecuperacion(correo: string): Promise<void> {
      await peticion("/auth/recuperar", { metodo: "POST", cuerpo: { correo } });
    },

    async restablecerContrasena(token: string, contrasena: string): Promise<void> {
      await peticion("/auth/restablecer", { metodo: "POST", cuerpo: { token, contrasena } });
    },

    async cambiarContrasena(contrasenaActual: string, contrasenaNueva: string): Promise<void> {
      await peticion("/auth/cambiar-contrasena", {
        metodo: "POST",
        cuerpo: { contrasenaActual, contrasenaNueva },
        autenticada: true,
      });
    },

    /**
     * Convierte la cuenta de cliente en una de prestador, con su RUT. La API
     * devuelve un token nuevo con el rol actualizado: se usa desde ya, sin
     * volver a iniciar sesión.
     */
    async convertirEnPrestador(rut: string): Promise<Usuario> {
      const sesion = leerSesion(await peticion("/auth/convertir-en-prestador", { metodo: "POST", cuerpo: { rut }, autenticada: true }));

      if (!sesion) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      tokenAcceso = sesion.accessToken;

      return sesion.usuario;
    },

    async iniciarSesion(correo: string, contrasena: string): Promise<Usuario> {
      const sesion = leerSesion(
        await peticion("/auth/login", { metodo: "POST", cuerpo: { correo, contrasena } }),
      );

      if (!sesion) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      tokenAcceso = sesion.accessToken;

      return sesion.usuario;
    },

    /** Al arrancar la app: la cookie httpOnly es lo único que sobrevive a una recarga. */
    async restaurarSesion(): Promise<Usuario | null> {
      const sesion = await refrescar();

      return sesion?.usuario ?? null;
    },

    async obtenerPerfil(): Promise<Usuario> {
      const cuerpo = await peticion("/auth/yo", { autenticada: true });
      const usuario = esObjeto(cuerpo) ? leerUsuario(cuerpo.usuario) : null;

      if (!usuario) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return usuario;
    },

    /** Lista pública, para el selector. */
    async listarComunas(): Promise<Comuna[]> {
      const cuerpo = await peticion("/comunas");

      if (!esObjeto(cuerpo) || !Array.isArray(cuerpo.comunas)) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return cuerpo.comunas.flatMap((comuna: unknown) => {
        const leida = leerComuna(comuna);
        return leida ? [leida] : [];
      });
    },

    /**
     * El perfil del prestador conectado, o null si todavía no lo crea. El 404
     * no es un error para quien llama: es justamente lo que dice que falta
     * completarlo.
     */
    async obtenerMiPerfilPrestador(): Promise<PerfilPrestador | null> {
      try {
        const perfil = leerPerfilPrestador(await peticion("/prestadores/yo", { autenticada: true }));

        if (!perfil) {
          throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
        }

        return perfil;
      } catch (error) {
        if (error instanceof ErrorApi && error.codigo === "PERFIL_NO_ENCONTRADO") {
          return null;
        }

        throw error;
      }
    },

    async guardarMiPerfilPrestador(datos: DatosPerfilPrestador): Promise<PerfilPrestador> {
      const perfil = leerPerfilPrestador(
        await peticion("/prestadores/yo", { metodo: "PUT", cuerpo: datos, autenticada: true }),
      );

      if (!perfil) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return perfil;
    },

    async obtenerMiIdentidad(): Promise<MiIdentidad> {
      const cuerpo = await peticion("/prestadores/yo/identidad", { autenticada: true });

      if (!esObjeto(cuerpo) || typeof cuerpo.cargasDisponibles !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return { identidad: leerEstadoIdentidad(cuerpo.identidad), cargasDisponibles: cuerpo.cargasDisponibles };
    },

    async subirDocumentoIdentidad(archivo: File): Promise<EstadoIdentidad> {
      const formulario = new FormData();
      formulario.append("documento", archivo);

      const cuerpo = await peticion("/prestadores/yo/identidad", {
        metodo: "POST",
        formulario,
        autenticada: true,
      });
      const identidad = esObjeto(cuerpo) ? leerEstadoIdentidad(cuerpo.identidad) : null;

      if (!identidad) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return identidad;
    },

    /** Identidades pendientes; con `prestadorId`, solo las de ese prestador. */
    async listarIdentidades(pagina: number, porPagina: number, prestadorId?: string): Promise<ColaIdentidades> {
      const consulta = new URLSearchParams({ estado: "PENDIENTE", pagina: String(pagina), porPagina: String(porPagina) });
      if (prestadorId) consulta.set("prestador", prestadorId);
      const cuerpo = await peticion(`/admin/identidades?${consulta.toString()}`, { autenticada: true });

      if (
        !esObjeto(cuerpo) ||
        !Array.isArray(cuerpo.identidades) ||
        typeof cuerpo.total !== "number" ||
        typeof cuerpo.pagina !== "number" ||
        typeof cuerpo.porPagina !== "number"
      ) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return {
        identidades: cuerpo.identidades.flatMap((fila: unknown) => {
          const leida = leerIdentidadEnCola(fila);
          return leida ? [leida] : [];
        }),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    /** URL firmada de corta duración. No se guarda en ningún lado: se usa y se descarta. */
    async obtenerDocumentoIdentidad(id: string): Promise<{ url: string; expiraEn: string }> {
      const cuerpo = await peticion(`/admin/identidades/${encodeURIComponent(id)}/documento`, { autenticada: true });

      if (!esObjeto(cuerpo) || typeof cuerpo.url !== "string" || typeof cuerpo.expiraEn !== "string") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return { url: cuerpo.url, expiraEn: cuerpo.expiraEn };
    },

    /** `revision`: qué hizo con cada campo de la lectura automática (sin ella, el flujo manual de siempre). */
    async aprobarIdentidad(id: string, revision?: RevisionLectura): Promise<void> {
      await peticion(`/admin/identidades/${encodeURIComponent(id)}/aprobar`, {
        metodo: "PATCH",
        ...(revision ? { cuerpo: { revision } } : {}),
        autenticada: true,
      });
    },

    async rechazarIdentidad(id: string, motivo: string, revision?: RevisionLectura): Promise<void> {
      await peticion(`/admin/identidades/${encodeURIComponent(id)}/rechazar`, {
        metodo: "PATCH",
        cuerpo: revision ? { motivo, revision } : { motivo },
        autenticada: true,
      });
    },

    /**
     * Lo que la lectura automática leyó del documento de esa solicitud, o
     * null si no hay lectura (apagada o anterior a esta función).
     */
    async obtenerExtraccion(credencialId: string): Promise<ExtraccionDocumento | null> {
      const cuerpo = await peticion(`/admin/extracciones/${encodeURIComponent(credencialId)}`, { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerExtraccion(cuerpo.extraccion);
    },

    /** Catálogo del formulario. Público. */
    async listarTiposCertificacion(): Promise<TipoCertificacion[]> {
      const cuerpo = await peticion("/certificaciones/tipos");
      if (!esObjeto(cuerpo) || !Array.isArray(cuerpo.tipos)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerLista(cuerpo.tipos, leerTipoCertificacion);
    },

    async listarMisCertificaciones(): Promise<Certificacion[]> {
      const cuerpo = await peticion("/prestadores/yo/certificaciones", { autenticada: true });
      if (!esObjeto(cuerpo) || !Array.isArray(cuerpo.certificaciones)) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return leerLista(cuerpo.certificaciones, leerCertificacion);
    },

    /** Envía la certificación o el curso con su documento. El estado (PENDIENTE) lo fija el servidor. */
    async subirCertificacion(datos: DatosCertificacion, archivo: File): Promise<Certificacion> {
      const formulario = new FormData();
      for (const [campo, valor] of Object.entries(datos)) {
        if (valor.trim() !== "") formulario.append(campo, valor);
      }
      formulario.append("documento", archivo);

      const cuerpo = await peticion("/prestadores/yo/certificaciones", { metodo: "POST", formulario, autenticada: true });
      const certificacion = esObjeto(cuerpo) ? leerCertificacion(cuerpo.certificacion) : null;
      if (!certificacion) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return certificacion;
    },

    /** Certificaciones y cursos pendientes; con `prestadorId`, solo los de ese prestador. */
    async listarCertificacionesPendientes(pagina: number, porPagina: number, prestadorId?: string): Promise<ColaCertificaciones> {
      const consulta = new URLSearchParams({ estado: "PENDIENTE", pagina: String(pagina), porPagina: String(porPagina) });
      if (prestadorId) consulta.set("prestador", prestadorId);
      const cuerpo = await peticion(`/admin/certificaciones?${consulta.toString()}`, { autenticada: true });

      if (
        !esObjeto(cuerpo) ||
        !Array.isArray(cuerpo.certificaciones) ||
        typeof cuerpo.total !== "number" ||
        typeof cuerpo.pagina !== "number" ||
        typeof cuerpo.porPagina !== "number"
      ) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return {
        certificaciones: leerLista(cuerpo.certificaciones, leerCertificacionEnCola),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    /** URL firmada de corta duración, como la de la cédula: se usa y se descarta. */
    async obtenerDocumentoCertificacion(id: string): Promise<{ url: string; expiraEn: string }> {
      const cuerpo = await peticion(`/admin/certificaciones/${encodeURIComponent(id)}/documento`, { autenticada: true });

      if (!esObjeto(cuerpo) || typeof cuerpo.url !== "string" || typeof cuerpo.expiraEn !== "string") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return { url: cuerpo.url, expiraEn: cuerpo.expiraEn };
    },

    async aprobarCertificacion(id: string, revision?: RevisionLectura): Promise<void> {
      await peticion(`/admin/certificaciones/${encodeURIComponent(id)}/aprobar`, {
        metodo: "PATCH",
        ...(revision ? { cuerpo: { revision } } : {}),
        autenticada: true,
      });
    },

    async rechazarCertificacion(id: string, motivo: string, revision?: RevisionLectura): Promise<void> {
      await peticion(`/admin/certificaciones/${encodeURIComponent(id)}/rechazar`, {
        metodo: "PATCH",
        cuerpo: revision ? { motivo, revision } : { motivo },
        autenticada: true,
      });
    },

    /** Perfil público de un prestador: sin sesión. */
    async obtenerPrestadorPublico(id: string): Promise<PrestadorPublico> {
      const cuerpo = await peticion(`/prestadores/${encodeURIComponent(id)}/publico`);
      const prestador = esObjeto(cuerpo) ? leerPrestadorPublico(cuerpo.prestador) : null;
      if (!prestador) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return prestador;
    },

    async listarCategorias(): Promise<Categoria[]> {
      const cuerpo = await peticion("/categorias");
      return esObjeto(cuerpo) ? leerLista(cuerpo.categorias, leerCategoria) : [];
    },

    /** Reemplaza las comunas donde atiende el prestador. Devuelve las guardadas. */
    async definirComunasAtencion(comunaIds: number[]): Promise<Comuna[]> {
      const cuerpo = await peticion("/prestadores/yo/comunas", {
        metodo: "PUT",
        cuerpo: { comunaIds },
        autenticada: true,
      });
      return esObjeto(cuerpo) ? leerLista(cuerpo.comunas, leerComuna) : [];
    },

    async listarMisServicios(): Promise<{ servicios: ServicioPropio[]; requisitosPendientes: RequisitoPendiente[] }> {
      const cuerpo = await peticion("/servicios/mios", { autenticada: true });

      if (!esObjeto(cuerpo)) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return {
        servicios: leerLista(cuerpo.servicios, leerServicioPropio),
        requisitosPendientes: leerLista(cuerpo.requisitosPendientes, leerRequisito),
      };
    },

    async crearServicio(datos: DatosServicio): Promise<ResultadoServicio> {
      const resultado = leerResultadoServicio(
        await peticion("/servicios", { metodo: "POST", cuerpo: datos, autenticada: true }),
      );
      if (!resultado) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return resultado;
    },

    async editarServicio(id: string, datos: DatosServicio): Promise<ResultadoServicio> {
      const resultado = leerResultadoServicio(
        await peticion(`/servicios/${encodeURIComponent(id)}`, { metodo: "PUT", cuerpo: datos, autenticada: true }),
      );
      if (!resultado) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return resultado;
    },

    async eliminarServicio(id: string): Promise<void> {
      await peticion(`/servicios/${encodeURIComponent(id)}`, { metodo: "DELETE", autenticada: true });
    },

    /** Vista pública: sin sesión, y nunca con teléfono, correo ni RUT. */
    async obtenerServicioPublico(id: string): Promise<ServicioPublico> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(id)}`);
      const servicio = esObjeto(cuerpo) ? leerServicioPublico(cuerpo.servicio) : null;
      if (!servicio) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return servicio;
    },

    /** Sube una foto a un servicio propio. La API quita los metadatos y le pone nombre nuevo. */
    async subirImagenServicio(servicioId: string, archivo: File): Promise<ImagenPropia> {
      const formulario = new FormData();
      formulario.append("imagen", archivo);
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/imagenes`, {
        metodo: "POST",
        formulario,
        autenticada: true,
      });
      const imagen = esObjeto(cuerpo) ? leerImagenPropia(cuerpo.imagen) : null;
      if (!imagen) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return imagen;
    },

    async eliminarImagenServicio(servicioId: string, imagenId: string): Promise<void> {
      await peticion(`/servicios/${encodeURIComponent(servicioId)}/imagenes/${encodeURIComponent(imagenId)}`, {
        metodo: "DELETE",
        autenticada: true,
      });
    },

    /** Fija el orden de la galería. La primera es la portada y la miniatura. */
    async ordenarImagenesServicio(servicioId: string, ids: string[]): Promise<ImagenPropia[]> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/imagenes/orden`, {
        metodo: "PUT",
        cuerpo: { imagenes: ids },
        autenticada: true,
      });
      return esObjeto(cuerpo) ? leerLista(cuerpo.imagenes, leerImagenPropia) : [];
    },

    async listarImagenesModeracion(
      filtros: { estado?: EstadoImagen; pagina?: number; prestadorId?: string; sinRevisar?: boolean } = {},
    ): Promise<{ imagenes: ImagenModeracion[]; total: number; pagina: number; porPagina: number }> {
      const consulta = new URLSearchParams();
      if (filtros.estado) consulta.set("estado", filtros.estado);
      if (filtros.prestadorId) consulta.set("prestador", filtros.prestadorId);
      if (filtros.sinRevisar) consulta.set("sinRevisar", "true");
      if (filtros.pagina) consulta.set("pagina", String(filtros.pagina));
      const texto = consulta.toString();
      const cuerpo = await peticion(texto ? `/admin/imagenes?${texto}` : "/admin/imagenes", { autenticada: true });

      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return { imagenes: leerLista(cuerpo.imagenes, leerImagenModeracion), total: cuerpo.total, pagina: cuerpo.pagina, porPagina: cuerpo.porPagina };
    },

    /** «Las miré y están bien»: dejan de figurar como pendientes. Devuelve cuántas se marcaron. */
    async marcarImagenesRevisadas(ids: string[]): Promise<number> {
      const cuerpo = await peticion("/admin/imagenes/revisadas", { metodo: "PATCH", cuerpo: { ids }, autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.revisadas !== "number") throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return cuerpo.revisadas;
    },

    async ocultarImagen(imagenId: string, motivo: string): Promise<ImagenPropia> {
      const cuerpo = await peticion(`/admin/imagenes/${encodeURIComponent(imagenId)}/ocultar`, {
        metodo: "PATCH",
        cuerpo: { motivo },
        autenticada: true,
      });
      const imagen = esObjeto(cuerpo) ? leerImagenPropia(cuerpo.imagen) : null;
      if (!imagen) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return imagen;
    },

    /** La foto de perfil propia y, si se la retiraron, el motivo. */
    async obtenerMiFoto(): Promise<MiFoto> {
      const mia = leerMiFoto(await peticion("/cuenta/foto", { autenticada: true }));
      if (!mia) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return mia;
    },

    /** Sube o cambia la foto de perfil. La API quita los metadatos y le pone nombre nuevo. */
    async subirFotoPerfil(archivo: File): Promise<FotoPerfil> {
      const formulario = new FormData();
      formulario.append("imagen", archivo);
      const cuerpo = await peticion("/cuenta/foto", { metodo: "PUT", formulario, autenticada: true });
      const foto = esObjeto(cuerpo) ? leerImagenPublica(cuerpo.foto) : null;
      if (!foto) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return foto;
    },

    async quitarFotoPerfil(): Promise<void> {
      await peticion("/cuenta/foto", { metodo: "DELETE", autenticada: true });
    },

    /** Reporta la foto de perfil de otra cuenta. La API responde igual haya o no un reporte previo propio. */
    async reportarFotoPerfil(fotoId: string, datos: { motivo: MotivoReporteFoto; comentario: string | null }): Promise<string> {
      const cuerpo = await peticion(`/fotos-perfil/${encodeURIComponent(fotoId)}/reportes`, {
        metodo: "POST",
        cuerpo: datos,
        autenticada: true,
      });
      return esObjeto(cuerpo) && typeof cuerpo.mensaje === "string" ? cuerpo.mensaje : "Gracias. Revisaremos esta foto.";
    },

    /** Solo las fotos reportadas que esperan una decisión. */
    async fotosPerfilReportadas(pagina = 1): Promise<{ fotos: FotoReportada[]; total: number; pagina: number; porPagina: number }> {
      const cuerpo = await peticion(`/admin/fotos-perfil?pagina=${pagina}`, { autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return { fotos: leerLista(cuerpo.fotos, leerFotoReportada), total: cuerpo.total, pagina: cuerpo.pagina, porPagina: cuerpo.porPagina };
    },

    /** Retira la foto o desestima sus reportes, siempre con motivo. */
    async decidirFotoPerfil(fotoId: string, accion: "retirar" | "desestimar", motivo: string): Promise<void> {
      await peticion(`/admin/fotos-perfil/${encodeURIComponent(fotoId)}/${accion}`, { metodo: "PATCH", cuerpo: { motivo }, autenticada: true });
    },

    /** Reporta un servicio. La API responde igual haya o no un reporte previo propio. */
    async reportarServicio(servicioId: string, datos: { motivo: MotivoReporte; comentario: string | null }): Promise<string> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/reportes`, {
        metodo: "POST",
        cuerpo: datos,
        autenticada: true,
      });
      return esObjeto(cuerpo) && typeof cuerpo.mensaje === "string" ? cuerpo.mensaje : "Gracias. Revisaremos esta publicación.";
    },

    async retirarReporte(servicioId: string): Promise<void> {
      await peticion(`/servicios/${encodeURIComponent(servicioId)}/reportes/mio`, { metodo: "DELETE", autenticada: true });
    },

    /** El reporte abierto propio sobre ese servicio, o null. */
    async miReporte(servicioId: string): Promise<{ motivo: MotivoReporte; enviadoEn: string } | null> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/reportes/mio`, { autenticada: true });
      if (!esObjeto(cuerpo) || !esObjeto(cuerpo.reporte)) return null;
      const { motivo, enviadoEn } = cuerpo.reporte;
      return esMotivo(motivo) && typeof enviadoEn === "string" ? { motivo, enviadoEn } : null;
    },

    async colaReportes(
      filtros: { estado: "pendientes" | "resueltos"; pagina?: number; prestadorId?: string },
    ): Promise<{ casos: CasoCola[]; total: number; pagina: number; porPagina: number }> {
      const consulta = new URLSearchParams({ estado: filtros.estado });
      if (filtros.prestadorId) consulta.set("prestador", filtros.prestadorId);
      if (filtros.pagina) consulta.set("pagina", String(filtros.pagina));
      const cuerpo = await peticion(`/admin/reportes?${consulta.toString()}`, { autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return { casos: leerLista(cuerpo.casos, leerCaso), total: cuerpo.total, pagina: cuerpo.pagina, porPagina: cuerpo.porPagina };
    },

    async detalleReportes(servicioId: string): Promise<DetalleReportes> {
      const detalle = leerDetalleReportes(await peticion(`/admin/reportes/${encodeURIComponent(servicioId)}`, { autenticada: true }));
      if (!detalle) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return detalle;
    },

    /** Desestima u oculta, siempre con motivo. Devuelve el detalle actualizado. */
    async decidirReportes(servicioId: string, accion: "desestimar" | "ocultar", motivo: string): Promise<DetalleReportes> {
      const detalle = leerDetalleReportes(
        await peticion(`/admin/reportes/${encodeURIComponent(servicioId)}/${accion}`, { metodo: "PATCH", cuerpo: { motivo }, autenticada: true }),
      );
      if (!detalle) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return detalle;
    },

    /** Desestima la objeción u oculta la valoración, siempre con motivo. */
    async decidirValoracion(valoracionId: string, accion: "desestimar" | "ocultar", motivo: string): Promise<void> {
      await peticion(`/admin/reportes/valoraciones/${encodeURIComponent(valoracionId)}/${accion}`, {
        metodo: "PATCH",
        cuerpo: { motivo },
        autenticada: true,
      });
    },

    /**
     * Lista pública de valoraciones, con su resumen. Sin sesión. De un
     * servicio (su página) o de un prestador (su perfil: todos sus servicios).
     */
    async listarValoraciones(fuente: FuenteValoraciones, pagina = 1): Promise<PaginaValoraciones> {
      const base =
        "servicioId" in fuente
          ? `/servicios/${encodeURIComponent(fuente.servicioId)}`
          : `/prestadores/${encodeURIComponent(fuente.prestadorId)}`;
      const cuerpo = await peticion(`${base}/valoraciones?pagina=${pagina}`);
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return {
        resumen: leerResumenValoraciones(cuerpo.resumen),
        valoraciones: leerLista(cuerpo.valoraciones, leerValoracionPublica),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    /** La valoración propia de ese servicio y si se puede valorar hoy. */
    async miValoracion(servicioId: string): Promise<MiValoracion> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/valoraciones/mia`, { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      const motivo = cuerpo.motivo;
      return {
        valoracion: leerValoracionPropia(cuerpo.valoracion),
        puedeValorar: cuerpo.puedeValorar === true,
        motivo: motivo === "SIN_CONTACTO" || motivo === "PLAZO_VENCIDO" || motivo === "YA_VALORADA" || motivo === "PROPIO" ? motivo : null,
        plazoHasta: typeof cuerpo.plazoHasta === "string" ? cuerpo.plazoHasta : null,
      };
    },

    /** Publica la valoración propia de ese servicio, que queda definitiva. El estado lo fija el servidor. */
    async valorar(servicioId: string, datos: { calificacion: number; comentario: string | null }): Promise<ValoracionPropia> {
      const cuerpo = await peticion(`/servicios/${encodeURIComponent(servicioId)}/valoraciones`, {
        metodo: "POST",
        cuerpo: datos,
        autenticada: true,
      });
      const valoracion = esObjeto(cuerpo) ? leerValoracionPropia(cuerpo.valoracion) : null;
      if (!valoracion) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return valoracion;
    },

    /** Las valoraciones que recibió el prestador conectado. */
    async valoracionesRecibidas(pagina = 1): Promise<PaginaRecibidas> {
      const cuerpo = await peticion(`/prestadores/yo/valoraciones?pagina=${pagina}`, { autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return {
        resumen: leerResumenValoraciones(cuerpo.resumen),
        valoraciones: leerLista(cuerpo.valoraciones, leerValoracionRecibida),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    /** El prestador objeta una valoración recibida. No la oculta: la manda a revisión. */
    async objetarValoracion(valoracionId: string, datos: { motivo: MotivoObjecion; comentario: string | null }): Promise<void> {
      await peticion(`/valoraciones/${encodeURIComponent(valoracionId)}/objecion`, { metodo: "POST", cuerpo: datos, autenticada: true });
    },

    /** El plan del prestador con sesión, cuántos servicios usa y la comparación de planes. */
    async obtenerMiPlan(): Promise<MiPlan> {
      const cuerpo = await peticion("/prestadores/yo/plan", { autenticada: true });
      const plan = esObjeto(cuerpo) ? leerPlan(cuerpo.plan) : null;
      if (!esObjeto(cuerpo) || !plan || typeof cuerpo.serviciosQueOcupanCupo !== "number") throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      const suscripcion = esObjeto(cuerpo.suscripcion) && typeof cuerpo.suscripcion.termino === "string" ? cuerpo.suscripcion : null;
      return {
        plan,
        suscripcion: suscripcion
          ? {
              termino: String(suscripcion.termino),
              origen: suscripcion.origen === "PASARELA" ? "PASARELA" : "MANUAL",
              estado: suscripcion.estado === "EN_GRACIA" ? "EN_GRACIA" : "ACTIVA",
              pagadoHasta: typeof suscripcion.pagadoHasta === "string" ? suscripcion.pagadoHasta : null,
              seRenueva: suscripcion.seRenueva === true,
            }
          : null,
        serviciosQueOcupanCupo: cuerpo.serviciosQueOcupanCupo,
        puedeAgregarOtro: cuerpo.puedeAgregarOtro === true,
        planes: leerLista(cuerpo.planes, leerPlan),
        pagoEnLinea: cuerpo.pagoEnLinea === true,
        contratacionPendiente: cuerpo.contratacionPendiente === true,
      };
    },

    /** Los términos de la suscripción premium, para leerlos antes de contratar. Públicos. */
    async obtenerTerminosSuscripcion(): Promise<Terminos> {
      const cuerpo = await peticion("/terminos/suscripcion");
      if (!esObjeto(cuerpo) || typeof cuerpo.version !== "string" || typeof cuerpo.contenido !== "string") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return { version: cuerpo.version, vigenteDesde: typeof cuerpo.vigenteDesde === "string" ? cuerpo.vigenteDesde : "", contenido: cuerpo.contenido };
    },

    /**
     * Contrata el premium: devuelve la URL de Flow donde se registra la
     * tarjeta. Los datos de la tarjeta se escriben allá, nunca aquí.
     */
    async contratarPremium(versionTerminos: string): Promise<string> {
      const cuerpo = await peticion("/prestadores/yo/plan/contratar", {
        metodo: "POST",
        cuerpo: { aceptaTerminos: true, versionTerminos },
        autenticada: true,
      });
      if (!esObjeto(cuerpo) || typeof cuerpo.urlPago !== "string") throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return cuerpo.urlPago;
    },

    /** El prestador cancela su suscripción: deja de renovarse y mantiene lo pagado. */
    async cancelarMiSuscripcion(): Promise<{ mensaje: string; hasta: string | null }> {
      const cuerpo = await peticion("/prestadores/yo/plan/cancelar", { metodo: "POST", cuerpo: {}, autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.mensaje !== "string") throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return { mensaje: cuerpo.mensaje, hasta: typeof cuerpo.hasta === "string" ? cuerpo.hasta : null };
    },

    /** Para el panel: los pagos recibidos y los incidentes. */
    async listarPagosAdmin(): Promise<{ pagos: PagoAdmin[]; incidentes: IncidentePago[] }> {
      const cuerpo = await peticion("/admin/pagos", { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return { pagos: leerLista(cuerpo.pagos, leerPagoAdmin), incidentes: leerLista(cuerpo.incidentes, leerIncidentePago) };
    },

    /**
     * La franja de destacados: aparte de los resultados, que no cambian de
     * orden. En la portada, hasta 6; en la búsqueda, hasta 3 que coincidan
     * con los filtros. Pública.
     */
    async obtenerDestacados(filtros: Pick<FiltrosBusqueda, "q" | "categoria" | "comuna" | "precioMax">, lugar: "portada" | "busqueda"): Promise<ResultadoBusqueda[]> {
      const parametros = parametrosBusqueda(filtros);
      parametros.set("lugar", lugar);
      const cuerpo = await peticion(`/servicios/destacados?${parametros.toString()}`);
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerLista(cuerpo.destacados, leerResultadoBusqueda);
    },

    async listarSuscripcionesVigentes(): Promise<SuscripcionAdmin[]> {
      const cuerpo = await peticion("/admin/suscripciones", { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerLista(cuerpo.suscripciones, leerSuscripcionAdmin);
    },

    /** Un administrador activa el premium a un prestador. Plan, origen y fechas los fija el servidor. */
    async activarPremium(datos: { correo: string; meses: number; motivo: string }): Promise<void> {
      await peticion("/admin/suscripciones", { metodo: "POST", cuerpo: datos, autenticada: true });
    },

    async cancelarSuscripcion(id: string, motivo: string): Promise<void> {
      await peticion(`/admin/suscripciones/${encodeURIComponent(id)}/cancelar`, { metodo: "POST", cuerpo: { motivo }, autenticada: true });
    },

    /** Búsqueda pública: sin sesión, solo servicios publicados de prestadores verificados. */
    async buscarServicios(filtros: FiltrosBusqueda): Promise<PaginaBusqueda> {
      const consulta = parametrosBusqueda(filtros).toString();
      const cuerpo = await peticion(consulta ? `/servicios?${consulta}` : "/servicios");

      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return {
        resultados: leerLista(cuerpo.resultados, leerResultadoBusqueda),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
        incluyeRelacionados: cuerpo.incluyeRelacionados === true,
        sugerencias: leerLista(cuerpo.sugerencias, leerCategoria),
      };
    },

    /** La agenda de la cuenta: las citas en que es cliente o prestador. */
    async listarCitas(): Promise<Cita[]> {
      const cuerpo = await peticion("/citas", { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerLista(cuerpo.citas, leerCita);
    },

    /** Una cita, con los choques de horario de quien puede confirmarla. */
    async obtenerCita(id: string): Promise<DetalleCita> {
      return leerDetalleCita(await peticion(`/citas/${encodeURIComponent(id)}`, { autenticada: true }));
    },

    /** Registra la fecha que ya acordaron. Quién propone y el estado los fija el servidor. */
    async proponerCita(datos: DatosProponerCita): Promise<Cita> {
      const cuerpo = await peticion("/citas", { metodo: "POST", cuerpo: datos, autenticada: true });
      const cita = esObjeto(cuerpo) ? leerCita(cuerpo.cita) : null;
      if (!cita) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return cita;
    },

    async confirmarCita(id: string): Promise<DetalleCita> {
      return leerDetalleCita(await peticion(`/citas/${encodeURIComponent(id)}/confirmar`, { metodo: "POST", autenticada: true }));
    },

    async rechazarCita(id: string, motivo: string | null): Promise<Cita> {
      return leerDetalleCita(await peticion(`/citas/${encodeURIComponent(id)}/rechazar`, { metodo: "POST", cuerpo: { motivo }, autenticada: true })).cita;
    },

    async cancelarCita(id: string, motivo: string): Promise<Cita> {
      return leerDetalleCita(await peticion(`/citas/${encodeURIComponent(id)}/cancelar`, { metodo: "POST", cuerpo: { motivo }, autenticada: true })).cita;
    },

    async citaEnServicio(servicioId: string): Promise<CitaEnServicio> {
      const cuerpo = await peticion(`/citas/servicio/${encodeURIComponent(servicioId)}`, { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      const motivo = cuerpo.motivo;
      return {
        puedeProponer: cuerpo.puedeProponer === true,
        motivo: motivo === "PROPIO" || motivo === "SIN_CONTACTO" || motivo === "PROPUESTA_ABIERTA" ? motivo : null,
        propuestaAbierta: leerCita(cuerpo.propuestaAbierta),
      };
    },

    /** Quienes contactaron al prestador con sesión: con quién puede agendar. */
    async contactosParaAgendar(): Promise<ContactoAgenda[]> {
      const cuerpo = await peticion("/citas/contactos", { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return leerLista(cuerpo.contactos, leerContactoAgenda);
    },

    /** Los servicios que la cuenta registró como contratados: solo los propios. */
    async listarContrataciones(pagina = 1): Promise<PaginaContrataciones> {
      const cuerpo = await peticion(`/contrataciones?pagina=${pagina}`, { autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return {
        contrataciones: leerLista(cuerpo.contrataciones, leerContratacion),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    /** Si puede registrar ese servicio como contratado, y lo que ya registró de él. */
    async contratacionesEnServicio(servicioId: string): Promise<ContratacionesEnServicio> {
      const cuerpo = await peticion(`/contrataciones/servicio/${encodeURIComponent(servicioId)}`, { autenticada: true });
      if (!esObjeto(cuerpo)) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return {
        puedeRegistrar: cuerpo.puedeRegistrar === true,
        motivo: cuerpo.motivo === "PROPIO" || cuerpo.motivo === "SIN_CONTACTO" ? cuerpo.motivo : null,
        contrataciones: leerLista(cuerpo.contrataciones, leerContratacion),
      };
    },

    /** El prestador y las copias del título y del nombre los fija el servidor. */
    async registrarContratacion(datos: { servicioId: string; fechaContratacion: string; notas?: string | null }): Promise<Contratacion> {
      const cuerpo = await peticion("/contrataciones", { metodo: "POST", cuerpo: datos, autenticada: true });
      const contratacion = esObjeto(cuerpo) ? leerContratacion(cuerpo.contratacion) : null;
      if (!contratacion) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return contratacion;
    },

    async editarContratacion(id: string, datos: { fechaContratacion?: string; notas?: string | null }): Promise<Contratacion> {
      const cuerpo = await peticion(`/contrataciones/${encodeURIComponent(id)}`, { metodo: "PATCH", cuerpo: datos, autenticada: true });
      const contratacion = esObjeto(cuerpo) ? leerContratacion(cuerpo.contratacion) : null;
      if (!contratacion) throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      return contratacion;
    },

    async eliminarContratacion(id: string): Promise<void> {
      await peticion(`/contrataciones/${encodeURIComponent(id)}`, { metodo: "DELETE", autenticada: true });
    },

    /** Registra el contacto en la API y devuelve el teléfono. Exige sesión. */
    async obtenerContacto(prestadorId: string, servicioId: string): Promise<string> {
      const consulta = new URLSearchParams({ servicio: servicioId });
      const cuerpo = await peticion(
        `/prestadores/${encodeURIComponent(prestadorId)}/contacto?${consulta.toString()}`,
        { autenticada: true },
      );

      if (!esObjeto(cuerpo) || typeof cuerpo.telefono !== "string") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return cuerpo.telefono;
    },

    /** Prestadores con algo por revisar y cuánto de cada tipo: el panel organizado por prestador. */
    async pendientesPorPrestador(pagina = 1): Promise<PaginaPendientes> {
      const cuerpo = await peticion(`/admin/pendientes?pagina=${pagina}`, { autenticada: true });
      if (!esObjeto(cuerpo) || typeof cuerpo.total !== "number" || typeof cuerpo.pagina !== "number" || typeof cuerpo.porPagina !== "number") {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }
      return {
        prestadores: leerLista(cuerpo.prestadores, leerPrestadorConPendientes),
        pagina: cuerpo.pagina,
        porPagina: cuerpo.porPagina,
        total: cuerpo.total,
      };
    },

    async obtenerResumenAdmin(): Promise<ResumenAdmin> {
      const resumen = leerResumen(await peticion("/admin/resumen", { autenticada: true }));

      if (!resumen) {
        throw new ErrorApi(500, "RESPUESTA_INESPERADA", MENSAJE_GENERICO, []);
      }

      return resumen;
    },

    async cerrarSesion(): Promise<void> {
      try {
        await peticion("/auth/logout", { metodo: "POST" });
      } finally {
        // Aunque la llamada falle, en el navegador la sesión queda cerrada.
        tokenAcceso = null;
      }
    },
  };
}

export type ClienteApi = ReturnType<typeof crearClienteApi>;

/** Instancia única de la aplicación. Las pruebas crean la suya con crearClienteApi(). */
export const clienteApi = crearClienteApi();
