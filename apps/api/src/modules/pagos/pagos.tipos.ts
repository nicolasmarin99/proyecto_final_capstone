/**
 * Puerto de salida hacia la pasarela de pago.
 *
 * El resto de la aplicación depende de esta interfaz, nunca de Flow: las
 * pruebas usan el proveedor simulado (sin red) y la API de producción, Flow.
 * Igual que el correo, el almacenamiento y los embeddings.
 *
 * LOS DATOS DE TARJETA NUNCA PASAN POR AQUÍ. Ningún método recibe ni
 * devuelve un número de tarjeta: el prestador la escribe en el formulario
 * del proveedor (redirección del navegador) y nuestra API solo conoce
 * identificadores opacos (cliente, suscripción, cobro). Eso mantiene al
 * proyecto fuera del alcance de PCI-DSS.
 *
 * Todo lo que devuelve un proveedor se obtiene CONSULTÁNDOLO por una llamada
 * autenticada con nuestras credenciales, nunca del cuerpo de un aviso que
 * llegó desde internet.
 */
export interface ProveedorPagos {
  /** Se guarda en cada fila: «flow» o «simulado». */
  readonly nombre: NombreProveedor;

  /**
   * Crea el cliente en el proveedor y devuelve su id. IDEMPOTENTE por
   * usuario: si el proveedor ya tiene un cliente con ese usuario (un intento
   * anterior lo creó y falló después), devuelve ese mismo.
   */
  crearCliente(datos: DatosCliente): Promise<string>;

  /**
   * Pide la página donde el cliente registrará su tarjeta. Devuelve a dónde
   * redirigir el navegador.
   */
  iniciarRegistro(datos: DatosRegistro): Promise<RegistroIniciado>;

  /** Después del formulario: ¿quedó registrada la tarjeta? Consulta al proveedor con el token. */
  resultadoRegistro(tokenRegistro: string): Promise<ResultadoRegistro>;

  /** Crea la suscripción al plan premium del proveedor. El primer cobro lo hace el proveedor. */
  crearSuscripcion(datos: { idClienteExterno: string; referencia: string }): Promise<{ idSuscripcionExterna: string }>;

  /** El estado de una suscripción y sus cobros, según el proveedor. */
  consultarSuscripcion(idSuscripcionExterna: string): Promise<SuscripcionExterna>;

  /**
   * El cobro al que se refiere el token de un aviso de pago, según el
   * proveedor. null: el proveedor no reconoce el token (aviso inventado).
   */
  consultarPago(token: string): Promise<PagoExterno | null>;

  /** Cancela: al final del período pagado, o de inmediato. */
  cancelarSuscripcion(idSuscripcionExterna: string, cuando: "al_final_del_periodo" | "ahora"): Promise<void>;
}

export type NombreProveedor = "flow" | "simulado";

export interface DatosCliente {
  /** Nuestro id del usuario: es el externalId del cliente en el proveedor. */
  usuarioId: string;
  nombre: string;
  correo: string;
}

export interface DatosRegistro {
  idClienteExterno: string;
  /** Adónde vuelve el navegador tras registrar la tarjeta (firmada, ver pagos.firma.ts). */
  urlRetorno: string;
}

export interface RegistroIniciado {
  tokenRegistro: string;
  /** Página del proveedor (https) a la que se redirige el navegador. */
  urlRedireccion: string;
}

export interface ResultadoRegistro {
  registrada: boolean;
  idClienteExterno: string | null;
}

export type EstadoSuscripcionExterna = "INACTIVA" | "ACTIVA" | "EN_PRUEBA" | "CANCELADA";

export interface SuscripcionExterna {
  idSuscripcionExterna: string;
  idClienteExterno: string;
  /** La referencia que le dimos al crearla (nuestro id), si el proveedor la devuelve. */
  referencia: string | null;
  estado: EstadoSuscripcionExterna;
  cobros: CobroExterno[];
}

export type EstadoCobro = "IMPAGO" | "PAGADO" | "ANULADO";

/** Un cobro (en Flow, «importe» o invoice) de un período de la suscripción. */
export interface CobroExterno {
  idCobroExterno: string;
  /** Orden del pago que lo saldó (flowOrder), si existe. */
  ordenExterna: string | null;
  monto: number;
  moneda: string;
  estado: EstadoCobro;
  /** Hubo un intento de cargo fallido (tarjeta vencida, sin cupo...). */
  conError: boolean;
  periodoInicio: Date | null;
  periodoTermino: Date | null;
  pagadoEn: Date | null;
}

export type EstadoPagoExterno = "PENDIENTE" | "PAGADO" | "RECHAZADO" | "ANULADO";

/** Un pago, consultado con el token de un aviso. */
export interface PagoExterno {
  ordenExterna: string;
  monto: number;
  moneda: string;
  estado: EstadoPagoExterno;
  /** Correo de quien pagó, según el proveedor. */
  correoPagador: string | null;
}

/**
 * Un fallo al hablar con el proveedor. `transitorio`: vale la pena reintentar
 * (sin conexión, caído). Si no, el proveedor RECHAZÓ la petición, y
 * `detalleProveedor` trae su mensaje (sin credenciales) para decidir qué
 * decirle a la persona.
 */
export class ErrorProveedorPagos extends Error {
  constructor(
    mensaje: string,
    readonly transitorio: boolean,
    readonly detalleProveedor: string = "",
  ) {
    super(mensaje);
    this.name = "ErrorProveedorPagos";
  }
}
