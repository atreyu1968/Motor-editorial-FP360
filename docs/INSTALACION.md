# Motor Editorial FP360 · Instalación y actualización
**Versión candidata alfa 0.27.2 — Windows x64**

## 1. Antes de instalar
Windows 10/11 de 64 bits, Microsoft Edge WebView2 Runtime y espacio suficiente para la biblioteca y sus copias. Consulta los requisitos de soporte de tu centro; no desactives las políticas de seguridad. La versión todavía no dispone de firma digital de distribución verificada. Si Windows o la organización bloquean un instalador, consulta al responsable informático. No desactives SmartScreen, antivirus o restricciones corporativas.

## 2. Descarga y comprobación
En GitHub Actions, abre una ejecución completada correctamente y descarga el artefacto Candidata-FP360-Windows-0.27.2. Descomprime en una carpeta local. Elige el EXE de instalación NSIS o el MSI (no ambos). El manifiesto y SHA256SUMS.txt documentan tamaño y huella; comprueba el SHA-256 con PowerShell:

    Get-FileHash .\FP360-0.27.2-Windows-setup.exe -Algorithm SHA256

Compara la huella completa con el manifiesto. La huella comprueba integridad frente a la referencia publicada, no la identidad del editor ni sustituye una firma digital.

## 3. Actualización
Abre la versión anterior. En Copias y recuperación crea una copia SQLite completa en almacenamiento protegido, conserva también los documentos y entregas externas y comprueba la ubicación. Cierra todas las instancias. Ejecuta el instalador del mismo tipo que utilizabas y conserva la ruta de instalación. Abre FP360, comprueba los módulos, versiones, originales y registros. No elimines la copia previa. Si aparece un error de carga no crees ni sobrescribas datos: conserva la base y solicita soporte.

## 4. Datos y recuperación
La aplicación guarda fp360.sqlite3 en el directorio de datos de la aplicación (normalmente %APPDATA%\net.redfp360.motor.editorial). No edites ese archivo directamente ni sincronices una base abierta mediante carpetas compartidas. El asistente inspecciona las copias, verifica integridad y SHA-256 de originales, y crea una copia anterior en recovery antes de restaurar. La restauración sustituye, no fusiona. Los documentos externos y entregas originales requieren copias separadas. La base no está cifrada por la aplicación: usa almacenamiento autorizado, permisos de usuario y cifrado institucional.

## 5. Alcance de las pruebas
La candidata solo se ensambla si pasan las pruebas JavaScript, Chromium, Rust, auditoría editorial y comprobaciones de instaladores. La prueba Windows instala silenciosamente la versión previa 0.25.0 y actualiza a la nueva con una base sintética, compara la huella del ejecutable instalado con la esperada para NSIS y la de la base; extrae administrativamente el MSI y contrasta su huella propia. Tauri cambia únicamente un marcador interno del tipo de paquete durante el empaquetado y restaura el binario original; se calculan las huellas exactas esperadas para cada formato y no se ignoran diferencias arbitrarias. Abre además el ejecutable instalado en WebView2, navega por cuatro áreas y verifica carga de motores, comunicación IPC, guardado de un cambio sintético y recuperación del original. No prueba todos los entornos Windows ni sustituye una actualización piloto real. La auditoría editorial utiliza LibreOffice y PyMuPDF, no Microsoft Office. No hay prueba real de Moodle ni API. 


## Configurar una API una sola vez (Windows)

Abre Inteligencia artificial → Perfiles API protegidos. Elige proveedor, modelo y clave, y guarda el perfil. En las siguientes sesiones deja vacía la clave temporal; el motor nativo utiliza el perfil cifrado del usuario actual. Puedes sustituirlo o eliminarlo. El perfil no se traslada con los proyectos. En un equipo nuevo configura tu propia clave. No se guardan las claves en la biblioteca ni en los ZIP.

## Trasladar datos a otro equipo

En Copias y recuperación utiliza Exportar módulo activo. Marca la opción de incluir alumnado y calificaciones únicamente si necesitas transferir los registros reservados. En la otra instalación utiliza Incorporar módulos de otra instalación y selecciona el archivo SQLite. No se sobrescriben módulos que ya existan. Para migrar toda la biblioteca, exporta la copia completa y restaúrala en el nuevo equipo; la restauración completa sustituye los proyectos existentes y guarda una copia de seguridad previa.

Los archivos SQLite contienen datos legibles para una persona con acceso al archivo: no tienen cifrado propio. Conserva las copias con información de alumnado en almacenamiento cifrado y autorizado; no compartas los paquetes reservados con el alumnado. Las entregas externas y los ZIP finales ya exportados se copian aparte. 
