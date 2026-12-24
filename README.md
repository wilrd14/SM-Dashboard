<div align="center">

# SM-Dashboard

**Las métricas de todas tus redes sociales, en un solo panel.**

[![CI](https://github.com/wilrd14/SM-Dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/wilrd14/SM-Dashboard/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-estricto-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/dashboard-dark.png">
  <img alt="Dashboard con los indicadores de los últimos 30 días y la gráfica de impresiones por red" src=".github/assets/dashboard-light.png" width="100%">
</picture>

<sub>Vista previa con datos de demostración.</sub>

</div>

## Qué es

SM-Dashboard reúne en una sola pantalla las métricas de Instagram, Facebook, X, LinkedIn, TikTok y YouTube, para no tener que abrir seis aplicaciones y comparar los números a mano. Es un panel privado, para un solo dueño, y solo consulta datos: no publica nada en tus redes.

## Qué hace

- **Dashboard:** seguidores, impresiones, alcance, interacciones y tasa de interacción de los últimos 7, 30 o 90 días, comparados con el periodo anterior.
- **Gráficas por red:** cada red con su color, y una tabla con los mismos datos.
- **Detalle de cuenta:** la evolución de cada cuenta y sus mejores publicaciones.
- **Publicaciones:** todas en una lista, con filtros y orden por fecha o por tasa de interacción.
- **Exportar a CSV:** los días y las redes que tengas elegidos.
- **Avisos:** cuando una sincronización falla o hay que volver a conectar una cuenta.
- **Tema claro y oscuro**, y diseño adaptado a móvil, tableta y escritorio.

Cada red da datos distintos. TikTok y X no ofrecen impresiones diarias, así que la app las estima con lo que crecen las visualizaciones entre sincronizaciones y las marca como «(estimado)».

## Stack

| Parte      | Tecnología                                         |
| ---------- | -------------------------------------------------- |
| Aplicación | Next.js 16 (App Router), React 19, TypeScript      |
| Interfaz   | Tailwind CSS 4, Radix UI, Recharts, Lucide         |
| Datos      | PostgreSQL 17, Drizzle ORM, Zod                    |
| Seguridad  | Cloudflare Access, tokens cifrados con AES-256-GCM |
| Pruebas    | Vitest, Playwright, axe-core                       |
| Producción | Cloudflare Workers (OpenNext), Hyperdrive y Neon   |

Es un monolito modular: cada área (cuentas, métricas, avisos, ajustes) vive en `src/modules/`, y cada red social es un adaptador en `src/modules/providers/`.

## Puesta en marcha local

Hace falta Node.js 24 y Docker.

1. Instala las dependencias con `npm install`.
2. Copia `.env.example` como `.env.local`. Sus valores sirven para empezar, con la red de demostración y sin login.
3. Levanta PostgreSQL con `docker compose up -d db`.
4. Crea las tablas:

   ```sh
   node --env-file=.env.local node_modules/drizzle-kit/bin.cjs migrate
   ```

5. Opcional: carga los datos de demostración. No lo hagas en una base con cuentas reales.

   ```sh
   node --env-file=.env.local --experimental-strip-types src/db/seed.ts
   ```

6. Arranca con `npm run dev` y abre http://localhost:3000.

En local no hay tarea programada: las cuentas se sincronizan al conectarlas o con "Sincronizar ahora".

| Acción                               | Comando                |
| ------------------------------------ | ---------------------- |
| Lint y tipos                         | `npm run lint`         |
| Tests                                | `npm test`             |
| E2E                                  | `npm run test:e2e`     |
| Compilar para Node                   | `npm run build`        |
| Compilar para Cloudflare (Linux)     | `npm run build:worker` |
| Crear una migración desde el esquema | `npm run db:generate`  |

Los tests de integración necesitan `DATABASE_URL_TEST` en el entorno y **vacían las tablas** de esa base. Tiene que ser una base solo para tests, ya migrada.

`npm run build:worker` se detiene si encuentra archivos `.env*`, porque OpenNext los copiaría al Worker con sus claves. Por eso solo se despliega desde GitHub Actions, donde no existen.

## Variables de entorno

<details>
<summary>Ver todas las variables</summary>

| Variable                                       | Uso                                                                                                            | En producción                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `DATABASE_URL`                                 | Conexión a PostgreSQL                                                                                          | No se define: la da Hyperdrive                |
| `DATABASE_URL_TEST`                            | Base de los tests de integración                                                                               | No se define                                  |
| `APP_URL`                                      | Dirección de la app, sin barra final                                                                           | `wrangler.jsonc`                              |
| `AUTH_MODE`                                    | `local` omite el acceso y solo vale en desarrollo                                                              | `wrangler.jsonc`, siempre `cloudflare-access` |
| `ENABLE_MOCK_PROVIDER`                         | Activa la red de demostración                                                                                  | `wrangler.jsonc`, siempre `false`             |
| `CF_ACCESS_TEAM_DOMAIN`                        | `https://<equipo>.cloudflareaccess.com`                                                                        | Secreto del Worker                            |
| `CF_ACCESS_AUD`                                | Etiqueta AUD de la aplicación de Access                                                                        | Secreto del Worker                            |
| `OWNER_EMAIL`                                  | El único email que puede entrar                                                                                | Secreto del Worker                            |
| `TOKEN_ENCRYPTION_KEY`                         | Cifra los tokens de las redes: 32 bytes en base64. Si se pierde o cambia, hay que reconectar todas las cuentas | Secreto del Worker                            |
| `CRON_SECRET`                                  | Protege la sincronización programada                                                                           | Secreto del Worker                            |
| `META_APP_ID`, `META_APP_SECRET`               | Instagram y Facebook                                                                                           | Secreto del Worker                            |
| `X_CLIENT_ID`, `X_CLIENT_SECRET`               | X                                                                                                              | Secreto del Worker                            |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn                                                                                                       | Secreto del Worker                            |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`    | TikTok                                                                                                         | Secreto del Worker                            |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`     | YouTube                                                                                                        | Secreto del Worker                            |

Las claves de las redes son opcionales: sin ellas, esa red aparece como no configurada. Para generar claves nuevas:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

</details>

## Registrar las apps de las redes

<details>
<summary>Ver las direcciones de retorno de cada red</summary>

En la consola de desarrollador de cada red, añade la dirección de retorno `<APP_URL>/api/connect/<platform>/callback`. La app solo pide permisos de lectura, salvo en LinkedIn, que exige `rw_organization_admin` para las estadísticas.

| Red       | Consola                                       | Retorno en producción                                      |
| --------- | --------------------------------------------- | ---------------------------------------------------------- |
| Instagram | https://developers.facebook.com/apps          | `https://panel.wilrd14.dev/api/connect/instagram/callback` |
| Facebook  | https://developers.facebook.com/apps          | `https://panel.wilrd14.dev/api/connect/facebook/callback`  |
| X         | https://console.x.com                         | `https://panel.wilrd14.dev/api/connect/x/callback`         |
| LinkedIn  | https://www.linkedin.com/developers/apps      | `https://panel.wilrd14.dev/api/connect/linkedin/callback`  |
| TikTok    | https://developers.tiktok.com/apps            | `https://panel.wilrd14.dev/api/connect/tiktok/callback`    |
| YouTube   | https://console.cloud.google.com/auth/clients | `https://panel.wilrd14.dev/api/connect/youtube/callback`   |

En local, la misma ruta sobre `http://localhost:3000`.

</details>

## Desplegar en Cloudflare

<details>
<summary>Ver los pasos</summary>

La app es un Worker (`sm-dashboard-panel`) en `panel.wilrd14.dev`, detrás de Cloudflare Access. No tiene dirección `workers.dev` ni de vista previa. `sm-dashboard.wilrd14.dev` es otro Worker, con las páginas públicas de privacidad y condiciones, y no se toca.

Los pasos 1 a 6 se hacen una sola vez y en este orden, para que la app nunca esté publicada sin Access.

#### 1. Neon

1. Crea un proyecto con PostgreSQL 17 en https://console.neon.tech.
2. En **Connect**, desactiva **Connection pooling** y copia la cadena de conexión. Es la directa: su servidor no lleva `-pooler`.

#### 2. Hyperdrive

Antes, contrata el plan Workers Paid: el gratuito da 10 ms de CPU por petición y la app necesita más.

1. En el panel de Cloudflare, abre **Hyperdrive** y crea una configuración con la cadena de Neon.
2. **Desactiva la caché de consultas.** Con ella, la app podría mostrar datos anteriores al último cambio.
3. Copia el identificador y ponlo en `wrangler.jsonc`, como `id` de `hyperdrive`. No es un secreto. Súbelo a `main`.

#### 3. Cloudflare Access

1. En **Zero Trust > Access controls > Applications**, crea una aplicación **Self-hosted and private** con el dominio público `panel.wilrd14.dev`, sin ruta, para que cubra todo.
2. Añade una política **Allow** cuyo único criterio sea **Emails** con tu email. No crees ninguna política **Bypass**.
3. Anota la etiqueta **AUD** de la aplicación y el dominio del equipo (`https://<equipo>.cloudflareaccess.com`).

#### 4. GitHub

En el repositorio, abre **Settings > Secrets and variables > Actions** y añade estos secretos:

| Secreto                 | Valor                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Token de API con la plantilla **Edit Cloudflare Workers**, limitado a tu cuenta y a la zona `wilrd14.dev` |
| `CLOUDFLARE_ACCOUNT_ID` | Identificador de la cuenta de Cloudflare                                                                  |
| `NEON_DATABASE_URL`     | La cadena directa de Neon del paso 1                                                                      |

#### 5. Primer despliegue

En **Actions > Deploy > Run workflow**, elige `main`. Compila, prueba el Worker compilado, aplica las migraciones en Neon y publica. El dominio lo crea el propio despliegue, así que `panel.wilrd14.dev` no debe tener antes un registro DNS.

Hasta completar el paso 6, la app responde "SM-Dashboard no está bien configurado". Es lo esperado: sin configuración no deja entrar a nadie.

#### 6. Secretos del Worker

En **Workers & Pages > sm-dashboard-panel > Settings > Variables and Secrets**, añade con el tipo **Secret** cada variable marcada como "Secreto del Worker" en la tabla de arriba. Genera valores nuevos para `TOKEN_ENCRYPTION_KEY` y `CRON_SECRET`, y guárdalos en un gestor de contraseñas. Si copias a Neon datos que ya tenías, usa la misma `TOKEN_ENCRYPTION_KEY` con la que se cifraron; con otra habría que reconectar todas las cuentas. Los siguientes despliegues los conservan.

#### 7. Comprobar

1. Abre https://panel.wilrd14.dev en una ventana privada: debe aparecer el login de Cloudflare Access y, tras entrar, el dashboard.
2. En el Worker, **Settings > Trigger Events** muestra el cron `0 * * * *`, que puede tardar 15 minutos en activarse. Tras la siguiente hora en punto, los registros muestran "Scheduled sync finished".

Para publicar cambios basta con repetir el paso 5.

OpenNext considera experimental el soporte de `proxy.ts`, que comprueba el token de Access en cada petición. Al actualizar Next.js u OpenNext, repite antes las pruebas del Worker. Access queda siempre por delante.

#### Sincronización programada

El Cron Trigger se ejecuta cada hora dentro del Worker y llama al endpoint `/api/cron/sync-metrics` sin salir a Internet. Cada ejecución sincroniza hasta 25 cuentas que lleven más de 6 horas sin actualizarse. Si falla alguna cuenta, sigue con las demás y deja un error en los registros del Worker. La ejecución solo figura como fallida si falla el endpoint entero.

Un programador externo también puede llamar a `POST /api/cron/sync-metrics` con la cabecera `Authorization: Bearer <CRON_SECRET>`, pero Access lo bloquea. Haría falta una aplicación de Access para `panel.wilrd14.dev/api/cron/*` con una política **Bypass**, que deja esa ruta pública. Úsalo solo si el Cron Trigger no sirve.

#### Volver atrás

- **Código:** en **Workers & Pages > sm-dashboard-panel > Deployments**, elige la versión anterior y pulsa **Rollback**. Después revierte el cambio en `main`, porque el siguiente despliegue publica lo que haya ahí.
- **Base de datos:** volver a otra versión del Worker no deshace las migraciones. Antes de un despliegue con migraciones, crea una rama en Neon como copia; para recuperar datos, usa **Backup & Restore** de Neon.
- **Cortar el acceso:** en Access, borra la política **Allow**. Sin ella no entra nadie, y la sincronización sigue.

</details>

## Autor

Hecho por **Williams R. Villavizar Hdez.**, desarrollador frontend y estudiante de Informática en Santo Domingo.

[wilrd14.dev](https://wilrd14.dev) · [GitHub](https://github.com/wilrd14)
