# Captura de FiveM con NUI

Este auxiliar local pide a Windows Graphics Capture un solo fotograma de la ventana de juego. Lavender lo devuelve a través de `lavender-qa.capture_screenshot` con `mode: "window"`. En la prueba real de FiveM se vieron el juego, el inventario HTML y el detalle emergente de un objeto. También pueden salir indicadores de rendimiento y otros elementos visibles dentro de esa ventana. Evitar que aparezcan datos privados.

## Requisitos

- Windows x64, Node.js 22 o superior y el recurso `lavender-qa` actualizado con el modo de ventana. `lavender-qa.get_capabilities` debe indicar `windowMode: "companion-required"`.
- FXServer y el cliente en el mismo equipo, con una única conexión a través de loopback y una sola ventana principal FiveM de GTA V sin minimizar. No se admite RedM ni la selección de otras aplicaciones o monitores. Mantener visible el menú durante la prueba.
- Si se usa el ZIP de Windows, extraerlo fuera de `resources`. Si se usa el código del fork, ejecutar `windows\build.cmd` desde la raíz con Visual Studio Build Tools para C++ x64 y el SDK de Windows con C++/WinRT. El ejecutable queda en `windows/bin`. No requiere npm install para el auxiliar.

## Una captura

1. Confirmar el ID actual con `list_clients` y `summary: true`. El jugador requiere `lavender_qa.target`. Si se usa un permiso temporal, ejecutar en la consola **local** de FXServer `add_ace player.2 lavender_qa.target allow` sustituyendo 2 por el ID actual. Evitar permisos globales.
2. Desde la carpeta del auxiliar ejecutar el siguiente ejemplo, adaptando la ruta al cfg privado de Lavender, el ID y una ruta de salida nueva fuera de Git.

```powershell
node capture.mjs "..\server-data\lavender-mcp.cfg.local" 2 ".\inventario.jpg"
```

3. Revocar el permiso temporal con `remove_ace player.2 lavender_qa.target allow` al terminar, también si falla la prueba. No reutilizar IDs tras una reconexión.

El comando lee el puerto y el token desde el cfg local, sin pasarlos como argumentos. Abre una sesión corta, crea una tubería local de un solo uso ligada a esa sesión y solicita la imagen al MCP. Solo se inicia el ejecutable cuando la petición demuestra que corresponde a esa reserva y ese jugador. La CLI guarda la imagen devuelta por MCP sin sobrescribir archivos existentes y libera la sesión. No necesita un puerto adicional, otro servidor HTTP ni una aplicación residente.

Para una integración propia, importar `withWindow` de `bridge.mjs` y envolver la llamada al MCP de esta forma, siempre en la misma sesión. Cerrar la sesión en un bloque `finally`.

```js
const image = await withWindow(session, serverId, () =>
    call('lavender-qa.capture_screenshot', { session, mode: 'window' })
)
```

El modo `game` continúa siendo el predeterminado, con el proveedor del servidor. Pedir `window` sin el auxiliar da un error explícito para impedir que una imagen sin HTML se confunda con una prueba de NUI. El límite de ventana es 1920 × 1080 y 2 MiB por JPEG.
