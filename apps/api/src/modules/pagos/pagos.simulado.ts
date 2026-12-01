import {
  ErrorProveedorPagos,
  type CobroExterno,
  type DatosCliente,
  type DatosRegistro,
  type EstadoSuscripcionExterna,
  type PagoExterno,
  type ProveedorPagos,
  type RegistroIniciado,
  type ResultadoRegistro,
  type SuscripcionExterna,
} from "./pagos.tipos.js";

/*
  Proveedor simulado: imita el comportamiento de Flow en memoria, SIN RED.
  Lo usan las pruebas (tests/setup.ts lo fuerza) y el desarrollo local para
  recorrer el flujo completo. env.ts impide arrancar con él en producción.

  Comportamiento por defecto, el de un pago que sale bien:
  - iniciarRegistro: la «página de la tarjeta» es directamente la URL de
    retorno (no hay formulario que mostrar) y la tarjeta queda registrada.
  - crearSuscripcion: emite y PAGA el primer cobro por `montoPlan`, como
    Flow, que cobra al momento cuando hay tarjeta registrada.
  Las pruebas cambian eso con configurar() y fabrican avisos con los
  métodos de abajo.
*/

interface SuscripcionSimulada {
  id: string;
  idCliente: string;
  referencia: string;
  estado: EstadoSuscripcionExterna;
  cobros: CobroExterno[];
}

export interface ConfiguracionSimulador {
  /** Monto con que se emiten los cobros. Por defecto, el del plan premium cargado por los maestros. */
  montoPlan: number;
  /** Si la «tarjeta» queda registrada al volver del formulario. */
  registroExitoso: boolean;
  /** Qué pasa con el primer cobro al crear la suscripción. */
  primerCobro: "pagado" | "rechazado" | "ninguno";
}

type MetodoProveedor = Exclude<keyof ProveedorPagos, "nombre">;

const CONFIGURACION_INICIAL: ConfiguracionSimulador = { montoPlan: 4990, registroExitoso: true, primerCobro: "pagado" };

function sumarMeses(fecha: Date, meses: number): Date {
  const resultado = new Date(fecha);
  resultado.setUTCMonth(resultado.getUTCMonth() + meses);
  return resultado;
}

export class ProveedorSimulado implements ProveedorPagos {
  readonly nombre = "simulado" as const;
  private configuracion: ConfiguracionSimulador = { ...CONFIGURACION_INICIAL };
  private secuencia = 0;
  private readonly clientes = new Map<string, { correo: string; externalId: string }>();
  private readonly registros = new Map<string, { idCliente: string; registrada: boolean | null }>();
  private readonly suscripciones = new Map<string, SuscripcionSimulada>();
  /** token de aviso → pago, como lo devolvería payment/getStatus. */
  private readonly pagos = new Map<string, PagoExterno>();
  /** Lo que se le pidió, para afirmar en las pruebas. */
  readonly cancelaciones: { idSuscripcionExterna: string; cuando: "al_final_del_periodo" | "ahora" }[] = [];
  /** Si se fija, la próxima llamada (o la próxima a ese método) falla con este error, una vez. */
  private fallaPendiente: { error: ErrorProveedorPagos; metodo: MetodoProveedor | null } | null = null;
  /** Cuántas veces se le pidió crear un cliente (para afirmar que se reutilizó). */
  clientesCreados = 0;

  private siguiente(prefijo: string): string {
    this.secuencia += 1;
    return `${prefijo}_sim_${this.secuencia}`;
  }

  private revisarFalla(metodo: MetodoProveedor): void {
    if (this.fallaPendiente && (this.fallaPendiente.metodo === null || this.fallaPendiente.metodo === metodo)) {
      const { error } = this.fallaPendiente;
      this.fallaPendiente = null;
      throw error;
    }
  }

  // ─── Control desde las pruebas ─────────────────────────────────────────

  configurar(cambios: Partial<ConfiguracionSimulador>): void {
    this.configuracion = { ...this.configuracion, ...cambios };
  }

  /** Vuelve al estado inicial: sin clientes, sin suscripciones, sin avisos. */
  reiniciar(): void {
    this.configuracion = { ...CONFIGURACION_INICIAL };
    this.clientes.clear();
    this.registros.clear();
    this.suscripciones.clear();
    this.pagos.clear();
    this.cancelaciones.length = 0;
    this.fallaPendiente = null;
    this.clientesCreados = 0;
  }

  /**
   * La próxima llamada al proveedor falla: Flow caído (transitorio) o un
   * rechazo con `detalle`. Con `metodo`, solo la próxima llamada a ese método.
   */
  fallarProximaLlamada(opciones: { transitorio?: boolean; metodo?: MetodoProveedor; detalle?: string } = {}): void {
    const transitorio = opciones.transitorio ?? true;
    this.fallaPendiente = {
      error: new ErrorProveedorPagos(transitorio ? "El proveedor simulado no respondió." : "El proveedor simulado rechazó la petición.", transitorio, opciones.detalle ?? ""),
      metodo: opciones.metodo ?? null,
    };
  }

  /** Marca el resultado del formulario de tarjeta de un registro concreto. */
  marcarRegistro(tokenRegistro: string, registrada: boolean): void {
    const registro = this.registros.get(tokenRegistro);
    if (!registro) throw new Error(`No hay un registro ${tokenRegistro}.`);
    registro.registrada = registrada;
  }

  /**
   * Emite un cobro nuevo en la suscripción (una renovación, por ejemplo) y
   * devuelve el token del aviso que el proveedor enviaría.
   */
  emitirCobro(
    idSuscripcionExterna: string,
    opciones: { estado?: "PAGADO" | "IMPAGO"; monto?: number; conError?: boolean; periodoInicio?: Date } = {},
  ): { token: string; cobro: CobroExterno } {
    const suscripcion = this.suscripciones.get(idSuscripcionExterna);
    if (!suscripcion) throw new Error(`No hay una suscripción ${idSuscripcionExterna}.`);
    const anterior = suscripcion.cobros.at(-1);
    const inicio = opciones.periodoInicio ?? anterior?.periodoTermino ?? new Date();
    const estado = opciones.estado ?? "PAGADO";
    const cobro: CobroExterno = {
      idCobroExterno: this.siguiente("inv"),
      ordenExterna: estado === "PAGADO" ? this.siguiente("ord") : null,
      monto: opciones.monto ?? this.configuracion.montoPlan,
      moneda: "CLP",
      estado,
      conError: opciones.conError ?? false,
      periodoInicio: inicio,
      periodoTermino: sumarMeses(inicio, 1),
      pagadoEn: estado === "PAGADO" ? new Date() : null,
    };
    suscripcion.cobros.push(cobro);
    const correo = this.clientes.get(suscripcion.idCliente)?.correo ?? null;
    const token = this.siguiente("tok");
    this.pagos.set(token, {
      ordenExterna: cobro.ordenExterna ?? this.siguiente("ord"),
      monto: cobro.monto,
      moneda: cobro.moneda,
      estado: estado === "PAGADO" ? "PAGADO" : "RECHAZADO",
      correoPagador: correo,
    });
    return { token, cobro };
  }

  /** Un pago real del proveedor que no pertenece a ninguna suscripción (p. ej. otro producto). */
  pagoSuelto(datos: { correo: string; monto: number }): string {
    const token = this.siguiente("tok");
    this.pagos.set(token, { ordenExterna: this.siguiente("ord"), monto: datos.monto, moneda: "CLP", estado: "PAGADO", correoPagador: datos.correo });
    return token;
  }

  /** El token de aviso de un cobro ya emitido, con el pagador que se indique. */
  avisoDeCobro(idSuscripcionExterna: string, idCobroExterno: string, correoPagador?: string): string {
    const suscripcion = this.suscripciones.get(idSuscripcionExterna);
    const cobro = suscripcion?.cobros.find((c) => c.idCobroExterno === idCobroExterno);
    if (!suscripcion || !cobro?.ordenExterna) throw new Error("Ese cobro no existe o no está pagado.");
    const token = this.siguiente("tok");
    this.pagos.set(token, {
      ordenExterna: cobro.ordenExterna,
      monto: cobro.monto,
      moneda: cobro.moneda,
      estado: "PAGADO",
      correoPagador: correoPagador ?? this.clientes.get(suscripcion.idCliente)?.correo ?? null,
    });
    return token;
  }

  /** Lo que el proveedor sabe de una suscripción, para afirmar en las pruebas. */
  verSuscripcion(idSuscripcionExterna: string): SuscripcionSimulada | undefined {
    return this.suscripciones.get(idSuscripcionExterna);
  }

  // ─── El puerto ─────────────────────────────────────────────────────────

  /** Como Flow: un externalId no se repite. Como nuestro adaptador: si ya existe, se reutiliza. */
  async crearCliente(datos: DatosCliente): Promise<string> {
    this.revisarFalla("crearCliente");
    for (const [id, cliente] of this.clientes) {
      if (cliente.externalId === datos.usuarioId) return id;
    }
    this.clientesCreados += 1;
    const id = this.siguiente("cus");
    this.clientes.set(id, { correo: datos.correo, externalId: datos.usuarioId });
    return id;
  }

  async iniciarRegistro(datos: DatosRegistro): Promise<RegistroIniciado> {
    this.revisarFalla("iniciarRegistro");
    if (!this.clientes.has(datos.idClienteExterno)) throw new ErrorProveedorPagos("El cliente no existe en el proveedor simulado.", false);
    const token = this.siguiente("reg");
    this.registros.set(token, { idCliente: datos.idClienteExterno, registrada: null });
    const destino = new URL(datos.urlRetorno);
    destino.searchParams.set("token", token);
    return { tokenRegistro: token, urlRedireccion: destino.toString() };
  }

  async resultadoRegistro(tokenRegistro: string): Promise<ResultadoRegistro> {
    this.revisarFalla("resultadoRegistro");
    const registro = this.registros.get(tokenRegistro);
    if (!registro) return { registrada: false, idClienteExterno: null };
    const registrada = registro.registrada ?? this.configuracion.registroExitoso;
    return { registrada, idClienteExterno: registro.idCliente };
  }

  async crearSuscripcion(datos: { idClienteExterno: string; referencia: string }): Promise<{ idSuscripcionExterna: string }> {
    this.revisarFalla("crearSuscripcion");
    for (const existente of this.suscripciones.values()) {
      if (existente.referencia === datos.referencia) return { idSuscripcionExterna: existente.id };
    }
    const id = this.siguiente("sus");
    this.suscripciones.set(id, { id, idCliente: datos.idClienteExterno, referencia: datos.referencia, estado: "ACTIVA", cobros: [] });
    if (this.configuracion.primerCobro === "pagado") this.emitirCobro(id, { periodoInicio: new Date() });
    if (this.configuracion.primerCobro === "rechazado") this.emitirCobro(id, { estado: "IMPAGO", conError: true, periodoInicio: new Date() });
    return { idSuscripcionExterna: id };
  }

  async consultarSuscripcion(idSuscripcionExterna: string): Promise<SuscripcionExterna> {
    this.revisarFalla("consultarSuscripcion");
    const suscripcion = this.suscripciones.get(idSuscripcionExterna);
    if (!suscripcion) throw new ErrorProveedorPagos("La suscripción no existe en el proveedor simulado.", false);
    return {
      idSuscripcionExterna: suscripcion.id,
      idClienteExterno: suscripcion.idCliente,
      referencia: suscripcion.referencia,
      estado: suscripcion.estado,
      cobros: suscripcion.cobros.map((cobro) => ({ ...cobro })),
    };
  }

  async consultarPago(token: string): Promise<PagoExterno | null> {
    this.revisarFalla("consultarPago");
    const pago = this.pagos.get(token);
    return pago ? { ...pago } : null;
  }

  async cancelarSuscripcion(idSuscripcionExterna: string, cuando: "al_final_del_periodo" | "ahora"): Promise<void> {
    this.revisarFalla("cancelarSuscripcion");
    const suscripcion = this.suscripciones.get(idSuscripcionExterna);
    if (!suscripcion) throw new ErrorProveedorPagos("La suscripción no existe en el proveedor simulado.", false);
    suscripcion.estado = "CANCELADA";
    this.cancelaciones.push({ idSuscripcionExterna, cuando });
  }
}
