import type { NextFunction, Request, Response } from "express";
import { env } from "../../env.js";
import { ErrorHttp } from "../../shared/errores.js";
import { alertarIntentoSospechoso } from "./pagos.alertas.js";
import { firmaValida } from "./pagos.firma.js";
import { esquemaAvisoProveedor, esquemaContratar, esquemaRetorno } from "./pagos.schema.js";
import { cancelarPorPrestador, contratar, panelPagos, procesarConfirmacion, procesarRetorno, terminosSuscripcion } from "./pagos.service.js";

function idDelUsuario(req: Request): string {
  if (!req.usuario) throw new ErrorHttp(401, "NO_AUTENTICADO", "Debes iniciar sesión para continuar.");
  return req.usuario.id;
}

/** La misma respuesta para todo aviso que no se procesa, sea cual sea el motivo: no se revela por qué. */
function acusarRecibo(res: Response): void {
  res.status(200).type("text/plain").send("ok");
}

function volverAMiPlan(res: Response, resultado: "confirmado" | "procesando" | "cancelado"): void {
  res.redirect(303, `${env.URL_WEB}/mi/plan?pago=${resultado}`);
}

// ─── Firma de las URL de aviso: van ANTES del parser del cuerpo ─────────

/**
 * Valida ?firma= de la URL de confirmación. Sin firma válida, responde lo
 * mismo que a un aviso aceptado, sin leer el cuerpo ni tocar la base, y
 * deja constancia (log y, con límite, correo al administrador).
 */
export function exigirFirmaConfirmacion(req: Request, res: Response, next: NextFunction): void {
  if (firmaValida("confirmacion", req.query.firma)) {
    next();
    return;
  }
  void alertarIntentoSospechoso("firma_invalida", req.ip);
  acusarRecibo(res);
}

/** Valida ?s=&firma= del retorno: la firma ata el retorno a UNA suscripción. */
export function exigirFirmaRetorno(req: Request, res: Response, next: NextFunction): void {
  const id = typeof req.query.s === "string" ? req.query.s : "";
  if (id && firmaValida(`retorno:${id}`, req.query.firma)) {
    next();
    return;
  }
  void alertarIntentoSospechoso("firma_invalida", req.ip);
  volverAMiPlan(res, "procesando");
}

// ─── Avisos ──────────────────────────────────────────────────────────────

export async function recibirConfirmacion(req: Request, res: Response) {
  const aviso = esquemaAvisoProveedor.safeParse(req.body);
  if (!aviso.success) {
    acusarRecibo(res);
    return;
  }
  await procesarConfirmacion(aviso.data.token, req.ip);
  acusarRecibo(res);
}

/** Flow hace volver al navegador con un POST (token en el cuerpo); el simulado, con un GET (token en la URL). */
export async function recibirRetorno(req: Request, res: Response) {
  const { s } = esquemaRetorno.parse(req.query);
  const aviso = esquemaAvisoProveedor.safeParse(req.method === "POST" ? req.body : { token: req.query.token });
  if (!aviso.success) {
    volverAMiPlan(res, "procesando");
    return;
  }
  volverAMiPlan(res, await procesarRetorno(s, aviso.data.token));
}

// ─── Prestador ───────────────────────────────────────────────────────────

export async function obtenerTerminosSuscripcion(_req: Request, res: Response) {
  res.status(200).json(await terminosSuscripcion());
}

export async function contratarPremium(req: Request, res: Response) {
  const { versionTerminos } = esquemaContratar.parse(req.body);
  res.set("Cache-Control", "no-store");
  res.status(201).json(await contratar(idDelUsuario(req), versionTerminos));
}

export async function cancelarMiSuscripcion(req: Request, res: Response) {
  res.status(200).json(await cancelarPorPrestador(idDelUsuario(req)));
}

// ─── Administración ──────────────────────────────────────────────────────

export async function listarPagos(_req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  res.status(200).json(await panelPagos());
}
