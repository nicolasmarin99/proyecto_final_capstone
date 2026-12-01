/**
 * Términos de la suscripción al plan Premium.
 *
 * Se aceptan al CONTRATAR, aparte de los términos generales de la cuenta: la
 * aceptación queda en aceptaciones_terminos_suscripcion, ligada a esa
 * contratación y a esta versión. Igual que los términos generales, una
 * versión publicada NO se modifica: cambiar el texto es agregar otra versión.
 *
 * El precio no va escrito aquí: es un dato de la tabla planes y se muestra
 * en «Mi plan» al contratar. Así un cambio de precio no deja este texto
 * desactualizado.
 *
 * Formato: el mismo que los términos generales (paginas/Terminos.tsx).
 *
 * ANTES DE COBRAR EN PRODUCCIÓN: hacer revisar este texto por un abogado,
 * en particular el retracto y la boleta.
 */

const CONTENIDO_2026_12 = `# Términos de la suscripción al plan Premium de LocalCL

Versión 2026-12, vigente desde el 1 de diciembre de 2026.

Estos términos se suman a los Términos y condiciones y Política de privacidad de LocalCL que aceptaste al crear tu cuenta, y rigen solo para la suscripción al plan Premium.

### 1. Qué contratas

El plan Premium es una suscripción mensual para cuentas de prestador. Incluye:

- Publicar servicios sin el límite del plan gratuito.
- Aparecer en la franja «Destacados», rotulada como publicidad. El orden de los resultados de búsqueda es el mismo para todos los prestadores, con o sin plan.

El plan no garantiza contactos, clientes ni ingresos.

### 2. Precio y cobro

El precio mensual es el que se muestra en «Mi plan» al momento de contratar, en pesos chilenos.

El cobro lo hace Flow (flow.cl), una pasarela de pago autorizada. Al contratar, Flow te pedirá registrar tu tarjeta en su propio sitio. LocalCL no recibe, no ve y no guarda los datos de tu tarjeta: solo recibe de Flow la confirmación de cada pago.

El primer cobro se hace al registrar la tarjeta y el plan se activa cuando Flow confirma el pago. Si el pago no se confirma, el plan no se activa y no se te cobra nada.

### 3. Renovación automática

La suscripción se renueva sola cada mes, en la misma fecha, con un cargo a la tarjeta registrada, hasta que la canceles. Te enviaremos por correo la confirmación de cada cobro.

Si cambiamos el precio, te avisaremos por correo al menos 30 días antes, y el nuevo precio regirá desde la renovación siguiente a ese plazo. Si no estás de acuerdo, puedes cancelar antes.

### 4. Si un cobro falla

Si el cargo de una renovación falla (por ejemplo, porque la tarjeta venció), no pierdes el plan de inmediato: lo mantienes 5 días más mientras Flow reintenta el cobro, y te avisamos por correo. Si en ese plazo el cobro no se logra, la cuenta pasa al plan gratuito.

### 5. Cancelación

Puedes cancelar cuando quieras desde «Mi plan», sin trámites ni costo. Al cancelar no se te hace ningún cobro más y mantienes el plan hasta el final del período que ya pagaste.

### 6. Derecho de retracto

Dentro de los 10 días siguientes a la contratación puedes retractarte escribiendo a localclnacional@gmail.com desde el correo de tu cuenta. Te devolveremos el monto pagado por el mismo medio de pago, a través de Flow, y el plan terminará en ese momento.

### 7. Qué pasa cuando el plan termina

Cuando el plan termina, por cancelación, por un cobro que no se logró o por cualquier otro motivo, tu cuenta pasa al plan gratuito:

- Tus servicios existentes NO se ocultan ni se borran: siguen publicados y visibles.
- Dejas de aparecer en la franja «Destacados».
- No puedes publicar servicios nuevos mientras tengas más de los que permite el plan gratuito.

### 8. Boleta

Por cada cobro se emitirá la boleta electrónica que corresponda según la normativa del Servicio de Impuestos Internos, y se enviará al correo de tu cuenta.

### 9. Contacto y reclamos

Para cualquier duda o reclamo sobre tu suscripción escribe a localclnacional@gmail.com. También puedes recurrir al Servicio Nacional del Consumidor (SERNAC), conforme a la Ley N.º 19.496 sobre Protección de los Derechos de los Consumidores.`;

export const TERMINOS_SUSCRIPCION_2026_12 = {
  version: "2026-12",
  vigenteDesde: new Date("2026-12-01T00:00:00-03:00"),
  contenido: CONTENIDO_2026_12,
};
