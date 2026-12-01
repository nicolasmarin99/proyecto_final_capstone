import { describe, expect, it } from "vitest";
import { instanteDesdeHoraChile, partesHoraChile, textoCitaChile } from "./agenda.js";

/*
  Cambios de horario de Chile continental (tz database, la misma que usan
  Node y los navegadores):
  - 2027-04-04 03:00 UTC: de UTC-3 a UTC-4. En hora local, el sábado 3 de
    abril se vuelve de 00:00 a 23:00: las 23:00–23:59 ocurren dos veces.
  - 2027-09-05 04:00 UTC: de UTC-4 a UTC-3. El domingo 5 de septiembre se
    salta de 00:00 a 01:00: las 00:00–00:59 no existen.
  Las pruebas no dependen de la zona horaria del equipo que las corre.
*/

function instante(fecha: string, hora: string): Date {
  const resultado = instanteDesdeHoraChile(fecha, hora);
  if (!("instante" in resultado)) throw new Error(`Se esperaba un instante y llegó ${resultado.error}`);
  return resultado.instante;
}

describe("instanteDesdeHoraChile", () => {
  it("en horario de verano Chile es UTC-3", () => {
    expect(instante("2026-12-15", "10:30").toISOString()).toBe("2026-12-15T13:30:00.000Z");
  });

  it("en horario de invierno Chile es UTC-4: la misma hora local es otro instante", () => {
    expect(instante("2027-06-15", "10:30").toISOString()).toBe("2027-06-15T14:30:00.000Z");
  });

  it("a ambos lados del cambio de abril, cada hora local cae en su desfase", () => {
    expect(instante("2027-04-03", "22:00").toISOString()).toBe("2027-04-04T01:00:00.000Z"); // UTC-3
    expect(instante("2027-04-04", "10:00").toISOString()).toBe("2027-04-04T14:00:00.000Z"); // UTC-4
  });

  it("una hora repetida (23:30 del 3 de abril de 2027) toma la primera vez que ocurre", () => {
    expect(instante("2027-04-03", "23:30").toISOString()).toBe("2027-04-04T02:30:00.000Z");
  });

  it("una hora que no existe (00:30 del 5 de septiembre de 2027) se rechaza", () => {
    expect(instanteDesdeHoraChile("2027-09-05", "00:30")).toEqual({ error: "HORA_INEXISTENTE" });
    expect(instante("2027-09-05", "01:00").toISOString()).toBe("2027-09-05T04:00:00.000Z");
  });

  it("formatos y fechas inválidas", () => {
    for (const [fecha, hora] of [["2027-02-30", "10:00"], ["2027-06-15", "25:00"], ["15-06-2027", "10:00"], ["2027-06-15", "10:3"]] as const) {
      expect(instanteDesdeHoraChile(fecha, hora), `${fecha} ${hora}`).toEqual({ error: "FORMATO_INVALIDO" });
    }
  });
});

describe("partesHoraChile y textoCitaChile", () => {
  it("un instante guardado en UTC se muestra en hora de Chile, con el desfase de su fecha", () => {
    expect(partesHoraChile(new Date("2026-12-15T13:30:00Z"))).toEqual({ fecha: "2026-12-15", hora: "10:30" });
    expect(partesHoraChile(new Date("2027-06-15T14:30:00Z"))).toEqual({ fecha: "2027-06-15", hora: "10:30" });
  });

  it("ida y vuelta: la hora que se escribe es la que se vuelve a mostrar, todo el año", () => {
    for (const fecha of ["2027-01-10", "2027-04-03", "2027-04-04", "2027-07-20", "2027-09-04", "2027-09-06", "2027-11-30"]) {
      expect(partesHoraChile(instante(fecha, "09:15"))).toEqual({ fecha, hora: "09:15" });
    }
  });

  it("el texto largo dice día, fecha y hora de Chile", () => {
    const texto = textoCitaChile(new Date("2027-06-15T14:30:00Z"));
    expect(texto).toMatch(/martes/);
    expect(texto).toMatch(/15 de junio de 2027/);
    expect(texto).toMatch(/10:30/);
  });
});
