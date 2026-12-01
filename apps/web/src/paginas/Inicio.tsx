import type { ClienteApi } from "../api/cliente";
import { CategoriasScroll } from "../componentes/landing/CategoriasScroll";
import { ComoFunciona } from "../componentes/landing/ComoFunciona";
import { CtaFinal } from "../componentes/landing/CtaFinal";
import { DestacadosPortada } from "../componentes/landing/DestacadosPortada";
import { Footer } from "../componentes/landing/Footer";
import { Hero } from "../componentes/landing/Hero";
import { Prestadores } from "../componentes/landing/Prestadores";

/**
 * Landing de LocalCL. La página solo decide el orden de las secciones; cada
 * una vive en componentes/landing y trae su propio contenido desde datos.ts.
 */
export default function PaginaInicio({ cliente }: { cliente?: ClienteApi }) {
  return (
    <div className="bg-blanco font-texto text-noche">
      <main>
        <Hero />
        <CategoriasScroll />
        {/* Solo si hay prestadores Premium que mostrar; rotulada como «Destacados». */}
        <DestacadosPortada cliente={cliente} />
        <ComoFunciona />
        <Prestadores />
        <CtaFinal />
      </main>
      <Footer />
    </div>
  );
}
