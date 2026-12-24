# lavender-qa

Extensión opcional de servidor para pruebas locales de Hispano. Se distribuye como recurso independiente en el mismo paquete que Lavender. Mantener el nombre de ambas carpetas. Requiere un entorno de desarrollo controlado, el token de Lavender y jugadores de prueba autorizados.

## Elegir el modo según la prueba

| Qué necesita comprobar QA | `mode` | Qué buscar en la imagen |
| --- | --- | --- |
| Mundo, iluminación, vehículos, objetos o animaciones | `game` (predeterminado) | Textura del juego. Revisar posición, encuadre y geometría. |
| Inventario, celular, HUD HTML, menús o notificaciones | `window` | Ventana de FiveM con la NUI visible. Revisar texto, recortes, alineación y superposición. |
| Una interfaz sobre una escena 3D | Ambos, en la misma escena | Comparar el mundo en `game` con la composición final en `window`. Son dos instantes distintos. |

Por ejemplo, para revisar la postura del personaje al tomar una selfie usa `game`. Para comprobar el marco del celular, el visor y el botón de disparo usa `window`. Para evaluar la foto que quedó en la galería comprueba el archivo guardado.

**Una captura `game` sin HTML no demuestra que falló la interfaz.** Si `window` no está disponible, registra la NUI como **sin verificar**. En el informe incluye el modo, el proveedor o auxiliar, qué debía verse y qué se vio. Una imagen fija tampoco prueba que un botón responda.

## Activación local

En el cfg privado de desarrollo, tras configurar el núcleo, sustituir el principal de ejemplo por el de un probador autorizado. No asignar el permiso a todo el servidor.

```cfg
set lavender_qa_local 1
add_ace resource.lavender-qa lavender_mcp.register_tool allow
add_ace identifier.license:REPLACE_WITH_TESTER_LICENSE lavender_qa.target allow
ensure lavender-mcp-server
ensure lavender-qa
```

Reiniciar la extensión tras cambiar el interruptor de registro y refrescar las herramientas del cliente MCP. El permiso del jugador se revisa al reservar, inspeccionar y capturar, incluso antes de devolver la imagen. Las restricciones afectan a esta extensión. El núcleo sigue permitiendo ejecutar código arbitrario y debe quedar exclusivamente en local.

## Flujo de prueba

1. Consultar `lavender-qa.get_capabilities` y `list_clients` con `summary=true`. Confirmar qué conexión corresponde a cada probador.
2. Ejecutar `lavender-qa.begin_session` con `serverId` y `alias` de hasta 32 letras ASCII, cifras, guiones o guiones bajos. Guardar el campo `session`. El alias y el cliente quedan reservados cinco minutos en la extensión. Abrir una sesión independiente por participante.
3. Ejecutar `lavender-qa.inspect_entity` con `session` para inspeccionar el ped en OneSync. Pasar `netId` para consultar una entidad de red del mismo bucket a 50 m o menos. No resuelve objetos locales, personajes del framework ni estado privado.
4. Elegir el modo con `captureGuide` de `get_capabilities`. Para el mundo 3D, llamar a `lavender-qa.capture_screenshot` con `{"session":"<id>","mode":"game"}`. Para NUI, mantener la interfaz abierta y usar `{"session":"<id>","mode":"window"}` dentro de `withWindow` con esa sesión. La alternativa `windows/capture.mjs` gestiona su propia reserva de principio a fin y se usa sin una reserva previa. El recurso admite una solicitud a la vez por cliente y devuelve un JPEG de hasta 2 MiB. La CLI guarda el archivo indicado y el cliente MCP puede conservar la imagen en la conversación.
5. Ejecutar `lavender-qa.end_session` con `session`. El cierre, la desconexión, el vencimiento o la parada liberan las reservas y descartan capturas pendientes. Una reconexión exige una nueva sesión. La reserva no bloquea acciones del núcleo ni revierte código arbitrario.

## Proveedores opcionales

FiveM prioriza [screencapture](https://github.com/itschip/screencapture) mediante `serverCapture`. FiveM y RedM admiten como alternativa un recurso llamado `screenshot-basic` con `requestClientScreenshot`, por ejemplo [la variante que declara RedM](https://github.com/btwentyone/screenshot-basic). Los proveedores se instalan por separado. El estado iniciado solo indica detección. Verificar juego, ventana correcta, NUI, desconexión y tamaño en cada plataforma. Sin proveedor siguen disponibles las sesiones y la inspección.

## Capturar NUI en FiveM para Windows

En `get_capabilities`, `detectedProvider` corresponde solo a `game`. Si vale `null`, aún se puede usar `window` cuando `windowMode` indica `companion-required`. Ese valor indica que se requiere el auxiliar, sin confirmar que esté ejecutándose. Con `unsupported`, como en RedM, la captura de ventana queda fuera del alcance actual.

El auxiliar usa Windows Graphics Capture en el mismo equipo que FXServer y FiveM. Exige un solo jugador conectado por loopback, autorizado, y una sola ventana de FiveM sin minimizar. Oculta datos privados antes de capturar. Ver `windows/README.md` en el fork o el paquete independiente de Windows. Si falla, Lavender no cambia automáticamente a `game`.

En la validación integrada se observaron los tres paneles del inventario y el detalle emergente de un objeto con `window`.

## Alcance de la captura del juego en FiveM

Con ScreenCapture 0.18.1 en FiveM, la prueba de inventario con foco NUI activo mostró el mundo, el personaje y su vista previa 3D. El JPEG no incluyó los paneles HTML. Para validar una interfaz, comprobar también la ventana del juego. Una interfaz ausente en la captura por sí sola no demuestra un error de renderizado.

El adaptador de ScreenCapture solicita `jpeg`. Al pasar `jpg` a la implementación probada, CEF generó PNG y el proveedor lo etiquetó como JPEG. Lavender comprueba el formato recibido y rechaza esos datos. El adaptador de screenshot-basic mantiene la opción `jpg` de su API.
