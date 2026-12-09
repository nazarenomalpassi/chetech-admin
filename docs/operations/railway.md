# Railway

El sistema de gestión corre entero en el proyecto **chetech** del workspace **Chetech** de Railway (región `us-east4`): la aplicación, la base, el inicio de sesión y los archivos. El proyecto de Supabase `chetechweb` queda sin tocar como respaldo de la copia del 18/11/2026 y, hasta que se mude, sigue atendiendo a la tienda.

## Direcciones

- Sistema: `https://gestion.chetechstore.com`. El dominio raíz `chetechstore.com` queda reservado para la tienda.
- DNS en Cloudflare: `gestion` es un CNAME al dominio que da Railway, **sin proxy** (nube gris), más el TXT `_railway-verify.gestion` que Railway pide para emitir el certificado. Con el proxy de Cloudflare activado el certificado no se renueva.
- Vercel ya no se usa para el sistema: el proyecto `chetech-admin` quedó pausado y `chetech-admin.vercel.app` no responde.

## Servicios

| Servicio | Qué hace |
| --- | --- |
| Sistema de gestion | La aplicación Next.js de este repo (`railway.json`). |
| Postgres | Postgres 17 con las extensiones de Supabase, en un volumen. |
| Gotrue Auth | Inicio de sesión (mismos usuarios y contraseñas que en Supabase). |
| Postgrest | La API REST que usa la aplicación. |
| Supabase Storage | Archivos de las órdenes y de la tienda, guardados en el bucket `S3` del proyecto. |
| Envoy | Puerta de entrada: es la dirección de `NEXT_PUBLIC_SUPABASE_URL`. |
| Supabase Studio y Postgres Meta | Panel para mirar tablas y correr SQL. Apagados, sin despliegue activo (ver "Gasto"). |

La red privada de Railway entrega direcciones IPv6, así que cada servicio tiene que escuchar en IPv6. PostgREST escucha solo en IPv4 por defecto: necesita `PGRST_SERVER_HOST=*6`; sin eso Envoy responde 503 a todo lo que va a `/rest/v1`.

La base no tiene acceso público desde el 09/12/2026 (se borró el proxy TCP, que recibía intentos de acceso fallidos). Para conectarse desde afuera, por ejemplo para un `pg_dump`, crear un proxy TCP temporal en **Postgres → Settings → Networking** y borrarlo al terminar. Las tareas de una sola vez (la copia desde Supabase y la de SQL puntual) también se borraron al terminar: guardaban credenciales.

La tienda tiene la **caché de Railway** encendida (**Tienda → Settings → Edge**, HTML en automático y limpieza del HTML en cada despliegue). Sirve desde el borde lo que la tienda marca como público: inicio, fichas de producto, páginas fijas, imágenes y archivos de la página. Carrito, cuenta, ingreso, catálogo con filtros y pedidos llevan `private, no-store` y siempre llegan a la tienda. El encabezado `x-cache` dice `HIT`, `STALE`, `MISS` o `DYNAMIC`. La gestión no la usa: es privada y sus archivos van por URL firmadas, que no tienen que quedar guardadas en el borde.

Realtime, Supavisor e Imgproxy no se instalaron: la mesa del taller consulta cada 25 segundos y no intenta conectarse al tiempo real salvo que `NEXT_PUBLIC_SUPABASE_REALTIME=on`; la aplicación no usa los otros dos.

## Inicio de sesión

- `GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL=10` en Gotrue Auth, como en Supabase en la nube. Sin esto (el valor por defecto de la instalación propia es 0), cuando varias ventanas o consultas renuevan la sesión a la vez el servidor rechaza las demás o cierra la sesión, y las páginas fallan con "permission denied".
- La aplicación usa un solo cliente de Supabase por pedido y reintenta la renovación cuando el servidor responde 409 (`src/lib/supabase/auth-fetch.ts`).

## Claves

Todos los secretos de la base salen de un único `ROOT_SECRET`, guardado como variable en Railway. La aplicación recibe `SUPABASE_ROOT_SECRET` como referencia a esa variable y `scripts/railway/with-supabase-keys.mjs` calcula la clave anónima al construir y al arrancar, con la misma derivación que los servicios de la base. Ninguna clave se copia a mano ni queda en el repositorio.

## Aplicación

- Railway no agrega cabeceras de seguridad: las define `next.config.ts` (HSTS, marco solo propio, `nosniff`, `Referrer-Policy`, `Permissions-Policy`) y oculta `X-Powered-By`.

- Origen: este repositorio. Se construye y arranca a través de `with-supabase-keys.mjs`, y Railway controla `/api/health`, que responde sin consultar la base.
- **Railway ya no lee `railway.json`.** Los comandos de construcción y arranque, el control de salud, la política de reinicio y el reposo están cargados en el panel del servicio (Settings) y valen esos; `railway.json` queda como referencia de lo mismo. Si un despliegue arranca con `next start` sin `with-supabase-keys.mjs`, la aplicación no tiene la clave de la base y rebota entre `/admin` y `/dashboard` sin parar (pasó el 08/12/2026 durante 13 minutos). La tienda tiene cargados los mismos comandos en su servicio.
- **Redeploy repite la configuración de la versión que se vuelve a publicar**, no la actual del panel. Para que un cambio de comandos se aplique hace falta un despliegue nuevo del último commit (en el panel, **Deploy Latest Commit**, o un commit nuevo en `main`).
- Una réplica y **Serverless** activado: si nadie usa el sistema durante un rato, se duerme y deja de consumir; el primer pedido después tarda unos segundos más y puede fallar una vez (se recarga). La mesa del taller consulta cada 25 segundos solo con la pestaña visible, así que una pestaña abierta y a la vista la mantiene despierta. Hasta el 08/12/2026 el ajuste estaba apagado en Railway y la aplicación no se dormía nunca.
- Variables: `NEXT_PUBLIC_SUPABASE_URL` (dirección pública de Envoy), `SUPABASE_ROOT_SECRET` (referencia), `NEXT_PUBLIC_APP_URL=https://gestion.chetechstore.com` (QR y enlaces de los comprobantes) y `NEXT_TELEMETRY_DISABLED=1`.
- Opcionales: las de ARCA y las de WhatsApp (ver `.env.example`). Fuera del entorno `production` de Railway, WhatsApp nunca envía mensajes.

## Migraciones de esquema

La base de Railway no tiene el historial `supabase_migrations` (la copia trajo solo los esquemas `public`, `private` y `document_access`). Las migraciones nuevas se escriben igual que antes (`supabase/migrations/`) y se aplican desde el editor SQL de Studio, en orden (primero hay que encenderlo, ver "Usar Studio"). El historial completo sigue en Supabase para `db:export-migrations`.

## La copia desde Supabase

El servicio de la copia se borró el 09/12/2026. Para repetirla hay que crear un servicio nuevo con raíz `scripts/railway/migrator` y sus variables. `scripts/railway/migrator/migrate.sh` borra la base de Railway, copia esquema, datos, usuarios, buckets, reglas de archivos y archivos, y al final compara la cantidad de filas de cada tabla entre las dos bases. Con `MIGRATE_MODE=check` solo se conecta y cuenta. **Después del corte la variable queda en `check`**: con `run`, un nuevo despliegue de la tarea borraría los datos cargados en Railway.

## Gasto

Objetivo: que el workspace no pase de los USD 20 por mes del plan Pro, que ya incluyen USD 20 de uso. Después de los ajustes del 08/12/2026 el uso medido ronda los USD 8 a 9 por mes, así que la factura es el fijo de USD 20. El ciclo de facturación va del 18 de cada mes al 18 del siguiente.

El control tiene cuatro capas. Cada una frena lo que se le escapa a la anterior.

**1. Solo corre lo necesario.** Casi todo el gasto es memoria encendida las 24 horas:

- **PostgREST**: `GHCRTS=-N2 -A4m`. Sin esto el runtime de Haskell abre un hilo y una zona de memoria por cada núcleo del servidor de Railway (no del contenedor) y ocupaba 0,40 GB; con dos hilos, unos 0,02 GB.
- **Envoy**: arranca con `--concurrency 2` (comando de inicio `/usr/local/bin/supabase-secrets --service gateway -- /docker-entrypoint.sh --concurrency 2`). Por defecto abre un trabajador por núcleo del servidor; pasó de 0,17 GB a 0,05 GB.
- **Storage**: `NODE_OPTIONS=--max-old-space-size=160`.
- **Studio y Postgres Meta**: sin despliegue activo (ver "Usar Studio").
- La tienda (servicio `Tienda`) y la aplicación tienen **Serverless**.
- Sin tareas de una sola vez guardadas: la copia desde Supabase y la de SQL puntual se borraron el 09/12/2026.
- La tienda sirve desde la caché de Railway lo que es público (ver "Servicios"); esas visitas no gastan cómputo de la tienda.

**2. Topes por servicio** (memoria / CPU), con margen sobre lo que usan: aplicación y tienda 0,75 GB / 1; Postgres 1 GB / 1; PostgREST y Storage 0,5 GB / 0,5; GoTrue y Envoy 0,25 GB / 0,5. Railway cobra lo que se usa, no el tope: el tope solo evita que un error dispare el consumo.

**3. Alertas por correo** (monitores en **Observability → Dashboard**, creados el 09/12/2026). Avisan cuando algo vuelve a consumir de más, antes de que se note en la factura:

| Bloque del tablero                          | Servicios                                                     | Avisa si pasa de | Qué suele significar                                                                     |
| ------------------------------------------- | ------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| Memoria de API, puerta y login              | PostgREST, Envoy, GoTrue                                      | 0,15 GB          | Se perdió `GHCRTS` o `--concurrency`, por ejemplo al reconstruir desde la plantilla.     |
| Servicios que deben estar apagados          | Studio y Postgres Meta                                        | 0,05 GB          | Studio quedó encendido después de una migración. Apagarlo (ver "Usar Studio").           |
| Memoria de gestión, tienda, base y archivos | Aplicación, Tienda, Postgres, Storage                         | 0,65 GB          | Un servicio se acerca a su tope: revisar sus registros antes de que Railway lo reinicie. |
| Disco de la base y del panel                | Los dos volúmenes                                             | 5 GB             | La base creció mucho (el 09/12/2026 usaba 1,2 GB).                                       |

El tablero suma el bloque **Gasto del proyecto en el ciclo**. El otro proyecto del workspace está apagado y tiene su propia alerta si se enciende algún servicio.

**4. Límites del workspace** (**Workspace → Usage → Update limits**; solo los cambia un administrador):

- Cómputo: aviso por correo y corte. Al llegar al corte Railway apaga **todos** los servicios del workspace; es el último recurso, no el control de todos los días.
- Agente de Railway: corte en USD 1 desde el 09/12/2026 (venía en USD 20). Su consumo se suma aparte del de cómputo.
- Hasta el cierre del ciclo del 18/12/2026 el cómputo queda con aviso a USD 20 y corte a USD 30: ese ciclo ya había pasado los USD 20 antes de los ajustes, y bajar el corte apagaría todo. Al abrir el ciclo siguiente se baja a aviso de USD 12 y corte de USD 19, que con el dólar del agente da un máximo de USD 20.

**Si llega una alerta o el aviso de USD 12:** abrir **Observability**, mirar "Memoria facturada por servicio" y comparar con los valores de arriba. Las causas vistas hasta ahora: Studio encendido, un servicio de la plantilla reconstruido sin sus variables, o Serverless desactivado en la aplicación o la tienda.

Este repositorio es público: GitHub Actions no cobra sus minutos.

**Cambiar variables de un servicio de la plantilla de Supabase.** Al guardar una variable, Railway vuelve a construir el servicio desde la rama `main` de la plantilla (`6ixfalls/supabase`), que puede traer versiones nuevas (así PostgREST pasó de 14.12 a 14.18 el 08/12/2026). Para cambiar solo la variable: guardarla sin desplegar (en el panel, cerrar el aviso de cambios sin aplicar; por la API, `skipDeploys`) y después **Redeploy** del último despliegue, que usa la misma versión.

### Usar Studio

Studio y Postgres Meta están apagados. No se borran: Studio guarda el `ROOT_SECRET` del que leen los demás servicios, y sus variables siguen vigentes aunque no corra. Para aplicar una migración:

1. En cada uno, **Deployments → ⋮ → Redeploy** del último despliegue.
2. En Envoy, poner `STUDIO_HOST=${{"Supabase Studio".RAILWAY_PRIVATE_DOMAIN}}` y `META_HOST=${{"Postgres Meta".RAILWAY_PRIVATE_DOMAIN}}` y entrar por la dirección de Envoy con el usuario del panel.
3. Al terminar: Envoy otra vez con `not_present` en las dos y, en Studio y Postgres Meta, **⋮ → Remove** sobre el despliegue activo. Despiertos gastan aunque nadie los use.

## Respaldo

- Railway guarda copias del volumen de Postgres: una diaria (se conserva 6 días) y una semanal (27 días), más la manual del 18/11/2026 posterior a la mudanza.
- El respaldo propio del sistema (`/api/backup` y `docs/operations/backup-restore.md`) sigue igual.
