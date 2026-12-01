# LocalCL

> Plataforma web y móvil para la búsqueda de servicios, con perfiles verificados, certificaciones y valoraciones de los prestadores.

![Estado](https://img.shields.io/badge/estado-en%20desarrollo-yellow)
![Licencia](https://img.shields.io/badge/licencia-MIT-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6)
![React](https://img.shields.io/badge/React-19-61DAFB)
![Node.js](https://img.shields.io/badge/Node.js-24-339933)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1)

Proyecto de Título — Ingeniería en Informática, Duoc UC — 2026

---

## Tabla de contenidos

- [Descripción](#descripción)
- [Tecnologías](#tecnologías)
- [Arquitectura](#arquitectura)
- [Instrucciones de instalación](#instrucciones-de-instalación)
- [Metodología de trabajo](#metodología-de-trabajo)
- [Integrantes y roles](#integrantes-y-roles)

---

## Descripción

LoclaCL es una plataforma que conecta a personas que necesitan un servicio con quienes lo ofrecen, retomando la lógica de la recordada guias amarillas pero especializada en servicios y enriquecida con información verificable del prestador.

A diferencia de un listado de contactos tradicional, cada prestador cuenta con un perfil que reúne su oferta de servicios, documentación que acredita su idoneidad y las valoraciones dejadas por clientes anteriores. El objetivo es reducir la incertidumbre del usuario al momento de contratar.

### Problema que resuelve

Actualmente la búsqueda de un prestador de servicios se apoya en recomendaciones informales o en publicaciones dispersas en redes sociales, sin ninguna forma de verificar la experiencia ni las credenciales de quien ofrece el servicio. Esto genera desconfianza en el cliente y dificulta la visibilidad de prestadores que sí cuentan con respaldo formal.

### Funcionalidades principales

- Búsqueda de servicios por texto libre, categoría y cercanía geográfica.
- Perfil público del prestador con descripción, servicios ofrecidos y datos de contacto.
- Carga y validación de certificados y documentos acreditativos.
- Sistema de valoraciones y comentarios de clientes.
- Panel de administración para moderación de contenido y validación de credenciales.
- Autenticación con tres perfiles diferenciados: cliente, prestador y administrador.

### Estado del proyecto

En desarrollo. Consulta nuestro github(https://github.com/nicolasmarin99/proyecto_final_capstone/tree/main) para ver el avance por sprint.

---

## Tecnologías

| Capa | Tecnología | Uso |
|---|---|---|
| Lenguaje | TypeScript | Lenguaje único en las tres capas del sistema |
| Frontend web | React 19 + Vite + Tailwind CSS | Sitio web y panel de administración |
| Aplicación móvil | React Native (Expo) | Aplicación para Android e iOS |
| Backend | Node.js + Express | API REST y reglas de negocio |
| ORM | Prisma | Acceso tipado a datos y migraciones |
| Base de datos | PostgreSQL 16 | Persistencia, búsqueda de texto completo y consultas geoespaciales |
| Archivos | Cloudinary | Almacenamiento de certificados e imágenes |
| Autenticación | JWT + bcrypt | Sesiones y resguardo de contraseñas |
| Infraestructura | Vercel · Render · Neon · Expo EAS | Despliegue de cada componente |
| Apoyo | Docker · Postman · GitHub Actions | Entorno local, pruebas de API e integración continua |

### Por qué este stack

La decisión central fue utilizar un solo lenguaje en todas las capas. React, React Native y Node.js comparten TypeScript, lo que permite reutilizar conocimiento y definiciones de tipos entre el cliente web, el cliente móvil y el servidor, en lugar de mantener tres tecnologías distintas con un equipo de dos personas.

**PostgreSQL** se eligió porque el modelo de datos es altamente relacional (un prestador tiene servicios, cada servicio tiene valoraciones) y porque su búsqueda de texto completo en español y la extensión PostGIS resuelven de forma nativa la funcionalidad principal del sistema, sin requerir un motor de búsqueda adicional.

---

## Arquitectura

El sistema sigue una arquitectura cliente–servidor de tres capas. Los clientes no acceden nunca a la base de datos de forma directa: toda operación pasa por la API, donde residen las reglas de negocio y la verificación de permisos.

```mermaid
graph TD
    A[Cliente Web<br/>React + Vite] -->|HTTPS / REST| C[API REST<br/>Node.js + Express]
    B[Cliente Móvil<br/>React Native] -->|HTTPS / REST| C
    C --> D[Capa de servicios<br/>Reglas de negocio]
    D --> E[Prisma ORM]
    E --> F[(PostgreSQL)]
    D --> G[Cloudinary<br/>Certificados e imágenes]
    C --> H[Autenticación JWT<br/>Control de acceso por rol]
```



## Instrucciones de instalación

### Requisitos previos

| Herramienta | Versión mínima | Verificar con |
|---|---|---|
| Node.js | 20.x | `node -v` |
| npm | 10.x | `npm -v` |
| Docker Desktop | — | `docker -v` |
| Git | — | `git --version` |
| Expo Go (móvil) | — | App instalada en el teléfono |

### 1. Clonar el repositorio

```bash
git clone https://github.com/[usuario]/[repositorio].git
cd [repositorio]
npm install
```

### 2. Levantar los servicios locales

```bash
docker compose up -d
```

Esto inicia dos contenedores:

| Servicio | Contenedor | Puertos | Para qué |
|---|---|---|---|
| PostgreSQL con PostGIS | `localcl-db` | `5432` | Base de datos |
| Mailpit | `localcl-correo` | `1025` SMTP · `8025` web | Bandeja de correo de desarrollo |

Verifica que ambos estén corriendo con `docker ps`.

#### Revisar los correos que envía la API

En desarrollo la API no manda correos al exterior: los entrega a **Mailpit**, que los
atrapa y los muestra en una bandeja web.

1. Abre **http://localhost:8025**
2. Ejecuta la acción que envía el correo (registrarte, pedir recuperación de cuenta)
3. El mensaje aparece en la bandeja al instante, con su cuerpo y sus enlaces

Esto permite probar los enlaces de verificación y de recuperación sin escribirle a
ninguna dirección real. Mailpit guarda los últimos 500 mensajes y se vacía al recrear
el contenedor.

Para que las pruebas automatizadas no dependan de Mailpit, el entorno de test usa
`CORREO_TRANSPORTE=memoria`, que guarda lo enviado en una lista dentro del proceso.

### 3. Configurar variables de entorno

Copia el archivo de ejemplo y completa los valores:

```bash
cp apps/api/.env.example apps/api/.env
```

```env
NODE_ENV=development
PORT=3000
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/localcl"
CORS_ORIGIN="http://localhost:5173"

# Mínimo 32 caracteres. Genera el tuyo con:
#   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
JWT_SECRET="cadena_larga_y_aleatoria"

# Base pública de la web, para armar los enlaces que se envían por correo.
URL_WEB="http://localhost:5173"

# Correo saliente. En desarrollo apunta al Mailpit de docker-compose.
CORREO_TRANSPORTE="smtp"
CORREO_SMTP_HOST="localhost"
CORREO_SMTP_PUERTO=1025
CORREO_REMITENTE="LocalCL <no-responder@localcl.cl>"

# Consulta si la contraseña elegida aparece en filtraciones conocidas, contra
# la API de rangos de Have I Been Pwned. Usa k-anonimato: solo viajan los cinco
# primeros caracteres del hash, nunca la contraseña. Si el servicio no responde,
# el registro continúa igual.
REVISAR_CONTRASENAS_FILTRADAS="true"
```

`env.ts` valida todo esto con Zod al arrancar: si falta una variable obligatoria o
`JWT_SECRET` es más corta de lo permitido, la API no levanta y dice cuál es el problema.

#### Enviar correo de verdad (producción)

En local Mailpit atrapa todo. Para que los enlaces de verificación y de
recuperación **lleguen a Gmail, Outlook u otro proveedor real**, hay que
configurar el transporte de producción:

1. Crear una cuenta en [Brevo](https://www.brevo.com) (plan gratuito).
2. **Verificar un remitente**: en *Senders & IP*, agregar la dirección desde la
   que saldrán los correos y confirmar el mensaje que llega a esa casilla. Sin
   dominio propio, este paso es lo que permite escribirle a cualquier
   destinatario.
3. Generar una clave en *SMTP & API* → *API Keys*.
4. Configurar en el servicio donde corre la API:

```env
CORREO_TRANSPORTE="produccion"
CORREO_REMITENTE="LocalCL <la-direccion-que-verificaste>"
CORREO_API_CLAVE="la-clave-generada"
URL_WEB="https://<el-dominio-real-de-la-web>"
```

> `URL_WEB` es crítica: los enlaces del correo se arman con ella. Si apunta a
> `localhost`, quien reciba el correo tendrá un enlace que no lleva a ninguna
> parte.

La API **se niega a arrancar** si se configura `produccion` sin la clave, en
vez de fallar recién al enviar el primer correo.

**Sobre la entrega**: que el código funcione no garantiza la bandeja de
entrada. Con un remitente verificado individualmente, el correo sale firmado
por el dominio del proveedor y no por el del remitente, así que puede caer en
spam. La solución definitiva es un dominio propio con SPF, DKIM y DMARC.

Para las pruebas de integración hace falta además una base separada:

```bash
docker exec localcl-db psql -U postgres -c "CREATE DATABASE localcl_test;"
cp apps/api/.env.test.example apps/api/.env.test
```

Y aplicarle las migraciones (las pruebas cargan sus propios datos maestros):

```bash
cd apps/api
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/localcl_test" npx prisma migrate deploy
```

> El archivo `.env` está excluido del repositorio mediante `.gitignore`. Nunca subas credenciales reales a GitHub.

#### Lectura automática de documentos (Gemini)

La revisión de identidades, certificaciones y cursos puede precargar los
datos del documento con Gemini (`gemini-3.5-flash-lite`). **Nunca aprueba
nada:** el administrador confirma o corrige cada campo y decide. Se configura
con estas variables:

```env
LECTURA_PROVEEDOR="gemini"        # "ninguno" la apaga (valor por defecto)
LECTURA_MODELO="gemini-3.5-flash-lite"
LECTURA_UMBRAL_CONFIANZA=0.7      # bajo esto, el campo se destaca en el panel
GEMINI_API_KEY="..."              # solo en el panel del servicio, nunca aquí
```

Los documentos que no se alcanzaron a leer al subirlos los procesa cada noche
(03:00 UTC) el workflow `.github/workflows/extracciones.yml`, que lee
`DATABASE_URL`, `GEMINI_API_KEY` y las tres credenciales de Cloudinary desde
los Secrets del repositorio. A mano: `npm run extracciones:procesar --workspace=@localcl/api`.

> **Decisión de privacidad registrada (17-11-2026).** La lectura usa una clave
> de Gemini en el **nivel gratuito**. En ese nivel, Google puede usar lo que se
> le envía —imágenes de cédulas, certificados y cursos de los prestadores, con
> su nombre y RUT— para mejorar sus productos, y personas pueden revisarlo
> ([condiciones](https://ai.google.dev/gemini-api/terms)). Con facturación
> activa, Google no lo hace. El responsable del proyecto eligió el nivel
> gratuito conociendo este riesgo. Para revertirlo sin cambiar código: activar
> la facturación del proyecto de Google Cloud (la misma clave pasa a ser de
> pago) o poner `LECTURA_PROVEEDOR="ninguno"`.

#### Pagos con Flow (plan Premium)

El plan Premium se cobra con [Flow](https://www.flow.cl) como suscripción
mensual. **Los datos de la tarjeta nunca pasan por la API:** el prestador la
registra en el sitio de Flow y la API solo guarda identificadores opacos
(cliente, suscripción, cobro). Con `PAGOS_PROVEEDOR="ninguno"` (el valor por
defecto) el pago en línea está apagado y el premium solo lo activa un
administrador.

```env
PAGOS_PROVEEDOR="flow"                      # "ninguno" lo apaga; "simulado" NO arranca en producción
FLOW_ENTORNO="sandbox"                      # "produccion" = dinero real (solo con NODE_ENV=production)
FLOW_API_KEY="..."                          # Flow → «Mis datos»
FLOW_SECRET_KEY="..."                       # Flow → «Mis datos»
FLOW_PLAN_ID="PremiumMensual"               # el planId del plan creado en Flow
PAGOS_URL_PUBLICA_API="https://api.ejemplo.cl"   # la URL pública de esta API
PAGOS_SECRETO_URL="..."                     # 32+ caracteres al azar; firma la URL de confirmación
```

Todas van solo en el panel del servicio donde corre la API (Render) y en los
Secrets de GitHub, nunca en el repositorio. Las credenciales están en «Mis
datos» de la cuenta de Flow: <https://www.flow.cl/app/web/misDatos.php>
(sandbox: <https://sandbox.flow.cl/app/web/misDatos.php>). Las de sandbox no
sirven en producción y viceversa.

**Qué URL se registra en Flow y dónde.** Flow avisa cada pago del plan a la
`urlCallback` **del plan**. Esa URL es la de confirmación de la API, con una
firma propia (Flow no firma sus avisos; ver
`apps/api/src/modules/pagos/pagos.firma.ts`). Para obtenerla, con las mismas
`PAGOS_URL_PUBLICA_API` y `PAGOS_SECRETO_URL` de producción:

```bash
npm run pagos:url-confirmacion --workspace=@localcl/api
# → https://api.ejemplo.cl/pagos/notificaciones/confirmacion?firma=...
```

1. En la cuenta de Flow, crea el plan de suscripción con:
   - `planId` = el valor de `FLOW_PLAN_ID`;
   - monto = el precio del plan PREMIUM en la tabla `planes` (hoy 4990, en CLP);
   - periodicidad mensual;
   - `urlCallback` = la URL que imprimió el comando.
   Si el formulario del panel no muestra el campo `urlCallback`, el plan se
   crea con el servicio `plans/create` de la API de Flow.
2. **La URL queda fija.** Flow no deja editar un plan que ya tiene suscriptores,
   salvo los días de prueba. Por eso `PAGOS_SECRETO_URL` es propia y no es la
   secretKey de Flow: así se puede rotar la secretKey sin romper la
   confirmación. Si alguna vez hay que cambiar `PAGOS_SECRETO_URL`, hay que
   crear un plan nuevo en Flow.
3. La URL de retorno (`/pagos/notificaciones/retorno`) **no** se registra: la
   API la envía firmada en cada contratación.
4. Si el monto del plan en Flow no coincide con el precio de la tabla
   `planes`, ningún pago activa el plan: queda como incidente en el panel y
   llega un correo al administrador.

**Antes de cobrar de verdad:** recorre el flujo completo con
`FLOW_ENTORNO="sandbox"` y las tarjetas de prueba de la documentación de Flow.
Las pruebas automatizadas nunca llaman a Flow: usan el proveedor simulado y
`apps/api/tests/setup.ts` bloquea toda petición a `flow.cl`.

**Reconciliación.** Render (plan gratuito) suspende la API por inactividad y
un aviso de Flow puede perderse. El workflow
`.github/workflows/pagos-reconciliacion.yml` consulta a Flow cada 6 horas y
aplica lo que falte. Es idempotente. Se activa creando, en Settings →
Secrets and variables → Actions:
- las **Variables** `PAGOS_PROVEEDOR=flow` y `FLOW_ENTORNO`;
- los **Secrets** `DATABASE_URL`, `FLOW_API_KEY`, `FLOW_SECRET_KEY`,
  `FLOW_PLAN_ID`, `PAGOS_SECRETO_URL`, `PAGOS_URL_PUBLICA_API`,
  `CORREO_API_CLAVE`, `CORREO_REMITENTE` y `URL_WEB`.

Para correrla a mano: `npm run pagos:reconciliar --workspace=@localcl/api`.

**Boleta electrónica de cada cobro.** En la API de Flow, un *invoice*
(«importe») es el cobro de un período de la suscripción, **no un documento
tributario**. Su documentación no dice que Flow emita boletas por cuenta del
comercio. Por lo tanto, la boleta la emite LocalCL, como contribuyente, por
cada cobro aprobado:
1. Antes del primer cobro real, quien cobra debe tener inicio de actividades
   ante el SII y estar habilitado para emitir boleta electrónica.
2. Por cada pago «Aprobado» del panel de administración (Pagos e
   incidentes), emite la boleta electrónica de servicios. Puede ser con el
   sistema gratuito del SII (sii.cl → Servicios online → Boleta electrónica)
   o con un proveedor de facturación electrónica. Usa el monto, la fecha y el
   N.º de orden de Flow que muestra el panel.
3. Envíala al correo del prestador. Los términos de la suscripción lo
   prometen (sección 8).

La API todavía no emite boletas: ese paso es manual. Confirma con un contador
el tratamiento tributario (afecto o exento de IVA) y si Flow ofrece emitir
boletas desde su panel; no se pudo verificar en su documentación.

### 4. Preparar el esquema y los datos de prueba

```bash
cd apps/api
npx prisma migrate dev      # Crea las tablas
npm run seed:maestros       # Regiones, comunas, categorías, tipos de credencial y términos
npx prisma db seed          # Carga datos de prueba (solo desarrollo)
npx prisma studio           # (Opcional) Explorador visual de la BD
```

### 5. Ejecutar los componentes

Cada uno en una terminal distinta:

```bash
# Backend  → http://localhost:3000
npm run dev --workspace=api

# Web      → http://localhost:5173
npm run dev --workspace=web

# Móvil    → escanear el código QR con Expo Go
npm run start --workspace=mobile
```


### Comandos útiles

```bash
npm run lint          # Análisis estático de código
npm run test          # Ejecutar pruebas
npx prisma migrate reset   # Reiniciar la base de datos desde cero
```

---

## Metodología de trabajo

El proyecto se desarrolla bajo un marco Scrum adaptado al contexto académico, con sprints de dos semanas alineados a las entregas de la asignatura.

### Ceremonias

| Ceremonia | Frecuencia | Propósito |
|---|---|---|
| Planificación de sprint | Inicio de cada sprint | Selección y estimación de historias de usuario |
| Reunión de sincronización | 2 veces por semana | Avance, bloqueos y coordinación |
| Revisión de sprint | Cierre de sprint | Demostración del incremento funcional |
| Retrospectiva | Cierre de sprint | Mejoras al proceso de trabajo |

### Gestión de tareas

El seguimiento se realiza mediante nuestro repositorio de GitHub, con las tareas descritas como historias de usuario y criterios de aceptación explícitos. Cada tarea se vincula a un requisito funcional numerado (`RF-01`, `RF-02`, …), lo que permite trazar cada línea de código hasta el requisito que la origina.

Flujo de estados: `Backlog → To Do → In Progress → In Review → Done`


## Integrantes y roles

| Integrante | Rol | Responsabilidades | GitHub |
|---|---|---|---|
| nicolas marin | responsable del proyecto | [Responsabilidades principales] | [
| martin nuñez | QA  | [Responsabilidades principales] |

**Docente guía:** marcela gonzalez
**Carrera:** Ingeniería en Informática — Duoc UC
**Período:** octavo semestre año 2026


