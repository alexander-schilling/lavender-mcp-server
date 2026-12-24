# Validación local de Hispano

## Preparación

1. En el fork, usar Node 22 o superior con `npm ci`, `npm run verify` y `npm run package`. El último comando regenera las carpetas de los recursos y del auxiliar, y copia `setup.mjs` en `.release`. Mantener los respaldos fuera de esa carpeta y de Git.
2. Antes de intervenir una instalación autorizada, detener las escrituras de QA. Ejecutar desde el fork `node scripts/backup-local.mjs "<ruta del recurso instalado>" "<carpeta nueva para el respaldo>"`. Elegir una carpeta privada en el mismo disco, fuera de resources y de los repositorios, con directorio padre existente. Usar un destino por servidor. El script copia sin mover el original, rechaza enlaces, separa los JSON de pruebas y comprueba SHA-256. Si falta `manifest.json` o no coincide el recuento esperado de archivos de QA, detener la migración. Conservar las credenciales y los cfg privados del operador por separado.
3. Con el servidor local detenido, ejecutar `node setup.mjs --target "<server-data>" --qa --dry-run` desde el paquete y revisar el destino. Repetir sin `--dry-run` para instalar. Revisar el arranque local, el respaldo indicado por el instalador y los [permisos de los probadores](./lavender-qa/README.md).

## Matriz para repetir en FiveM y RedM

- Comprobar versión en health y conexión autenticada. Reconectar el cliente tras cambiar el bundle. Confirmar IDs con la vista resumida y verificar la selección del personaje de prueba.
- En servidor y cliente ejecutar Lua con `print("before") Wait(100) print("after") return 42`. Esperar las dos líneas y el resultado en una llamada. Repetir con un error después de la espera. Probar un plazo de 100 ms frente a una espera de 500 ms sin efectos persistentes.
- Solapar dos promesas JS con mensajes diferentes. Comprobar su separación. Combinar un cliente conectado con un destino ausente y comprobar que se conserva la respuesta correcta.
- Tomar un cursor, reiniciar un recurso de prueba con verificación y consultar desde ese cursor. Repetir sin permiso de reinicio en un entorno aislado. Un estado iniciado sin un ciclo nuevo debe quedar sin confirmar.
- Comprobar un cliente autorizado y uno sin permiso. Probar reserva duplicada, inspección y desconexión. Una respuesta MCP con imagen simulada solo comprueba el transporte.
- [Elegir el modo de captura](./lavender-qa/README.md#elegir-el-modo-según-la-prueba) según el objetivo y registrar el modo junto a cada evidencia. Validar con `game` el personaje y la escena del cliente correcto. En FiveM local para Windows, mantener abierto el inventario y comprobar con `window` sus paneles HTML y el detalle de un objeto. Si falta el auxiliar o la plataforma indica `unsupported`, dejar la NUI sin verificar.
- Registrar versión, juego, artifact y evidencia sin credenciales. Si hay regresión, detener el recurso, retirar la extensión opcional y restaurar la carpeta anterior o la copia verificada de resource. Mantener evidence fuera de la instalación. Reconectar clientes y repetir la prueba básica.
