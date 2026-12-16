# Changelog

Cada sección `## [X.Y.Z]` se publica tal cual como "Novedades de esta versión" en la Microsoft Store
(máximo 1500 caracteres). El release falla si la versión de `package.json` no tiene sección aquí.

## [1.3.2] - 2026-12-16

- El ejemplo del nombre del sistema ya no incluye la razón social: basta con el software o proceso que firma.

## [1.3.1] - 2026-12-16

- Nueva herramienta Crear PFX: une el certificado emitido (.cer) con su llave privada (.key) en un archivo PFX protegido con contraseña, y avisa si no corresponden. Todo ocurre en tu equipo.
- El formulario pide el nombre del sistema, la razón social, el RUC y el área por separado.
- El RUC se valida con su dígito verificador.
- Aviso si el nombre del sistema es igual a la razón social.
- Nuevos límites, los mismos de la solicitud: área, 80 caracteres; región, 50; provincia, 100. La región no puede llevar guion.
- Los archivos se guardan con el RUC, el sistema y la fecha en el nombre, y se numeran si ya existen.
- El CSR generado queda a la vista después de guardarlo.
- Las herramientas tienen sus propias pestañas, separadas de los enlaces a FirmEasy.

## [1.2.1] - 2026-11-25

- Organización, nombre común y unidad organizacional aceptan hasta 128 caracteres; la dirección, hasta 256.
- Los errores se muestran junto a cada campo y apenas se supera un límite.
- Al guardar la llave privada y el CSR puedes elegir la carpeta.
- El CSR solo se puede guardar después de la llave privada, para no perderla.
- Aviso al cerrar la aplicación si quedan archivos sin guardar.
- Nueva opción avanzada: generar la llave dentro de un token PKCS#11.
- El tamaño de la llave RSA pasa a las opciones avanzadas.
- La sección Acerca muestra la versión y la fecha correctas.

## [1.2.0] - 2026-11-24

- Organización, nombre común y unidad organizacional aceptan hasta 128 caracteres; la dirección, hasta 256.
- Los errores se muestran junto a cada campo y apenas se supera un límite.
- Al guardar la llave privada y el CSR puedes elegir la carpeta.
- El CSR solo se puede guardar después de la llave privada, para no perderla.
- Aviso al cerrar la aplicación si quedan archivos sin guardar.
- Nueva opción avanzada: generar la llave dentro de un token PKCS#11.
- El tamaño de la llave RSA pasa a las opciones avanzadas.
