# Motor Editorial FP360 · 0.2.0 alfa

Compositor de prompts para Formación Profesional, cualquier familia, módulo y unidad. Parte del HTML universal desarrollado para el curso de IA docente.

## Disponible en esta alfa (código fuente)

- Interfaz original, biblioteca multimódulo y multiunidad, RA/CE, identidad visual por módulo, normas editoriales, reloj, modo discreto, prompts editables y exportación/importación JSON.
- ChatGPT, Gemini y DeepSeek seleccionables por unidad; adaptación de instrucciones al proveedor y apertura manual en el navegador. Sin API, sin envío automático de datos.
- Tauri 2 y almacenamiento SQLite local de la biblioteca como un documento JSON versionado; portapapeles y exportación nativos.
- El HTML también funciona en navegador con almacenamiento local.

## Compilación Windows

Requisitos: Windows 10/11, WebView2, herramientas C++ de Visual Studio, Rust estable y Node 22. En PowerShell desde la raíz:
```powershell
npm install
npm test
npm run tauri -- icon assets/icon.svg
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --bundles nsis,msi
```
El workflow Windows alfa realiza estos pasos y, si termina correctamente, ofrece los instaladores y el ejecutable en Actions. No se ha certificado su ejecución real en un ordenador Windows. El ejecutable suelto requiere WebView2 y usa datos del perfil local; no es una versión portable autocontenida. Instaladores sin firma digital en esta etapa.

## Uso

Selecciona módulo, unidad y plataforma. Introduce los textos oficiales o aporta las fuentes directamente a la IA. Pregunta si existen activos gráficos y guía, reutiliza los aprobados y pide autorización antes de completarlos. Copia los prompts y pégalos en el navegador. Comparte únicamente la ventana del chat; el modo discreto no oculta lo que se pega. Guarda copias JSON. Importar una biblioteca sustituye la actual previa confirmación. La biblioteca de originales de SQLite guarda archivos binarios de hasta 20 MiB por archivo, huellas SHA-256, versiones y estado activo/histórico por módulo. Importa originales desde la sección Identidad gráfica y exporta la versión que quieras adjuntar manualmente. Un JSON solo conserva configuración e inventario; la copia SQLite completa incluye originales y configuración. Elige un nombre nuevo para exportaciones y copias. Restauración manual: cierra la aplicación, conserva una copia del archivo actual y sustituye fp360.sqlite3 en la carpeta de datos de la aplicación por una copia íntegra. La interfaz de restauración y el ZIP por módulo siguen pendientes. Eliminar un módulo no borra físicamente sus archivos: quedan recuperables con su configuración/ID anterior. No se verifica todavía el contenido interno de PDF o imágenes ni su resolución; se comprueba extensión, tamaño e integridad de bytes.

## Hoja de ruta

1. Validación de instalación, interfaz, portapapeles, guardado y exportación en Windows.
2. Biblioteca de activos originales y versiones (implementación alfa); restauración guiada y copia ZIP por módulo pendientes.
3. Esquema común de intercambio de contenidos y validación de referencias RA/CE.
4. Motor editorial local DOCX/PDF con portadas a página completa, cabeceras/pies gráficos, relleno de celdas y recuadros, tablas multipágina y revisión renderizada.
5. Presentaciones, infografías, HTML y SCORM; copias antes de salida controlada.
6. Portafolios, pruebas objetivas y corrección por RA/CE.
7. Integración API opcional y segura, aprobación antes de enviar archivos, límites de consumo y almacén de credenciales.

No se publican claves API, documentos reales del alumnado ni datos personales. El repositorio es público. La versión alfa compone instrucciones, no genera todavía documentos editoriales por sí misma. No se han ejecutado pruebas de API.
