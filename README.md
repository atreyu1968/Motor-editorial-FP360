# Motor Editorial FP360 · 0.10.0 alfa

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
3. Taller editorial JSON v1: contrato de intercambio, importación, validación estructural, previsualización y versiones por unidad (implementación alfa). Contraste curricular y motor de renderizado pendientes.
4. Motor PDF y DOCX local (alfa 0.10.0); auditoría visual automatizada pendiente.
5. Presentaciones, infografías, HTML y SCORM; copias antes de salida controlada.
6. Portafolios, pruebas objetivas y corrección por RA/CE.
7. Integración API opcional y segura, aprobación antes de enviar archivos, límites de consumo y almacén de credenciales.

No se publican claves API, documentos reales del alumnado ni datos personales. El repositorio es público. La versión alfa compone instrucciones, no genera todavía documentos editoriales por sí misma. No se han ejecutado pruebas de API.

## Taller editorial universal

Selecciona el tipo de documento, copia su prompt JSON, pégalo en el proveedor elegido y recupera la respuesta. Valida y previsualiza antes de guardar. La estructura distingue alumnado y profesorado, referencias a criterios y cinco tipos de bloque: párrafo, lista, recuadro, tabla e imagen local. La validación no certifica exactitud curricular o didáctica; señala criterios no contrastados, referencias de imágenes no localizadas y discrepancias de proyecto. Los documentos se guardan por unidad como versiones independientes en la biblioteca JSON/SQLite. Límite inicial: 512 KiB/documento, 30 versiones/unidad y 28 MiB para la biblioteca al guardar un documento. La exportación JSON individual es interoperable. Se genera PDF local mediante el motor alfa; DOCX editable disponible en alfa. La vista previa es estructural y el contenido importado se trata como texto, no código. Véase [contrato editorial](docs/editorial-v1.md) y [ejemplo](examples/manual.json).

## Exportación PDF (alfa)

En Taller editorial selecciona una versión guardada y Generar PDF para revisión. El motor local jsPDF compone A4 con portada de imagen a sangre (recorte centrado sin deformación), cabecera/pie de activos originales activos, márgenes configurables, texto envuelto, tablas con cabeceras repetidas y filas divisibles, recuadros paginables y numeración. Si faltan activos aprobados o referencias, solicita confirmación y marca BORRADOR. Las imágenes se decodifican localmente y se convierten a JPEG para el PDF sin alterar el original. Los archivos finales no se sobrescriben. Usa fuentes PDF estándar WinAnsi (castellano y símbolos compatibles); rechaza caracteres no representables. La comprobación de límites geométricos no sustituye la revisión visual, accesibilidad ni contraste curricular. La exportación DOCX se genera con un motor separado que comparte las medidas editoriales. No incluye índices automáticos en esta alfa. Abre y revisa el PDF antes de distribuirlo. El bundle frontend/pdf-engine.js se genera con npm run build:pdf (automático en Tauri); el HTML fuente por sí solo no incluye el motor.

## Exportación Word (alfa 0.10.0)

Selecciona una versión del taller y pulsa Generar Word editable. El motor local OOXML crea un DOCX con texto, encabezados, tablas y recuadros editables, portada gráfica en la cabecera de primera página, cabecera y pie diferenciados en las páginas interiores, campos PAGE, márgenes de celda y encabezados repetibles. Usa la misma configuración geométrica que PDF; el procesador de textos resuelve la paginación, que puede diferir del PDF. El documento admite texto Unicode en OOXML; los glifos dependen de las fuentes instaladas. Si no existen activos aprobados, solo se permite borrador. El motor usa una copia JPEG preparada localmente; los originales no se modifican. Se bloquean tablas demasiado estrechas y sobrescrituras. El índice automático, la revisión renderizada en Word/LibreOffice, las pruebas con gráficos reales y la auditoría de accesibilidad siguen pendientes. Los dos bundles se generan con npm run build:editorial.

## Presentaciones PowerPoint (alfa 0.10.0)

Selecciona Presentación didáctica en el taller, copia el prompt JSON y guarda el contenido. También puedes convertir un documento ya guardado. Generar PowerPoint editable produce un PPTX horizontal 16:9 mediante PptxGenJS. Reutiliza una plantilla horizontal gráfica PNG/JPG/WEBP y las bandas aprobadas; si falta identidad gráfica o guía activa, exporta solo como borrador previa confirmación. Un PPTX de plantilla almacenado no se importa como tema en esta versión. Los párrafos, listas, recuadros y celdas se componen como objetos de texto y formas editables, no tablas nativas; las tablas extensas repiten la cabecera. Los originales gráficos se encajan o recortan sin deformarlos. Las notas contienen referencias curriculares y avisos, no un guion docente desarrollado. El número de diapositivas depende del contenido (máximo 200), no se garantiza la cantidad solicitada. El ajuste de texto es conservador, las comprobaciones geométricas no sustituyen el renderizado real. No se generan todavía gráficos de datos ni diagramas semánticos. Los tres motores se empaquetan localmente con npm run build:editorial.

## Colecciones de infografías (alfa 0.10.0)

Selecciona Colección de infografías en el taller, copia el prompt JSON y guarda el contenido. Generar colección de infografías exporta un ZIP con SVG vectoriales editables, PNG de 1920 × 1080, PDF panorámico recopilatorio rasterizado, JSON original, auditoría geométrica y LEEME. Cada sección inicia una lámina; las ideas y conceptos se distribuyen en tarjetas de dos columnas, las listas se convierten en pasos numerados y las tablas ocupan todo el ancho, repitiendo cabeceras si necesitan continuaciones. Las imágenes se recuperan de activos locales, incluidas las bandas y plantilla horizontal, y se encajan o recortan sin deformación. Los textos se miden con Canvas antes de componer SVG; se comprueban límites geométricos, pero falta la revisión real de la rasterización y de las fuentes instaladas. La guía visual debe estar activa y aprobada; no se interpreta automáticamente su paleta, se usa por ahora la paleta FP360 con las imágenes originales. El número de láminas depende del contenido (máximo 60), no se garantiza la cantidad solicitada. No se generan aún mapas conceptuales con conectores arbitrarios ni gráficos estadísticos a partir de datos. El PDF recopilatorio contiene imágenes rasterizadas; para editar textos utiliza SVG o JSON. Límite de ZIP 48 MiB. No se sobrescriben archivos. Se mantiene la identificación de borradores y materiales reservados.

## Taller de prácticas formativas HTML y SCORM (alfa 0.10.0)

El taller independiente importa contenido JSON fp360.practice.v1 (ejemplo en examples/practice.json), valida preguntas de elección única y cálculo numérico con tolerancia, y guarda hasta 30 versiones por unidad. Exporta HTML autocontenido o ZIP SCORM 1.2 con imsmanifest.xml. El progreso HTML usa localStorage y permite recuperar una copia del mismo recurso. En SCORM se usa exclusivamente el estado del LMS, con suspend_data limitado a 4096 caracteres; si no se puede inicializar o recuperar un estado coherente, se bloquea sin reiniciar. La copia del intento SCORM es evidencia no importable y puede contener el identificador de estudiante: guárdala de forma segura. Para finalizar o salir por los controles internos se exige verificar el archivo descargado; los cambios invalidan la verificación. La finalización exige una nueva copia del estado final. Se registra score.raw y completed al finalizar una práctica formativa. No hay protección absoluta frente a cierres externos o manipulación del cliente; las soluciones son accesibles en el código y no deben usarse como examen seguro. No hay banco aleatorio, pruebas objetivas oficiales, portafolios ni corrección abierta en esta alfa. No se envían datos a IA automáticamente. Se reutilizan las bandas gráficas locales, con borrador si falta guía o aprobación. Las pruebas unitarias no sustituyen un piloto en Moodle/AulaTIC ni una comprobación real del portapapeles, archivos y navegador.

La revisión 0.10.0 añade pruebas simuladas del ciclo de respuesta, verificación de una copia obsoleta, finalización, nueva copia, cierre, recuperación HTML y rechazo de estados LMS dañados. Si falla el registro de la nota, la copia de evidencia permanece disponible, pero no se permite el cierre controlado como si hubiera sido confirmado. La copia local permite continuar aunque el navegador deniegue el almacenamiento; un estado corrupto se mantiene bloqueado hasta recuperación. No equivale a validación en Moodle real.

## Portafolios evaluables RA/CE (alfa 0.10.0)

Maestro reservado fp360.portfolio.v1 (examples/portfolio.json): hasta 200 actividades, un CE por actividad, dificultad, puntos, elección única, cálculo numérico y respuesta abierta con rúbrica. La matriz comprueba el mínimo por cada CE declarado y bloquea la exportación del HTML si falta cobertura. No garantiza que los CE declarados constituyan todos los oficiales; contrasta la unidad completa. El HTML se construye con una lista explícita de campos públicos, sin correct, answer, tolerance, solution ni rubric. Revisa que el enunciado no revele la respuesta. El alumno introduce un código seudónimo, guarda localmente, verifica copia real y finaliza, exige otra copia final y permite recuperar copias compatibles en HTML. No hay autenticación ni control anti-IA absoluto ni SCORM evaluable todavía. La corrección docente importa una entrega finalizada y calcula puntos por CE y RA, con abiertas pendientes hasta introducir niveles de rúbrica y comentario. Las puntuaciones no aplican las ponderaciones oficiales de la programación ni determinan superación. El informe y el maestro se exportan separados del HTML; no se guardan entregas en SQLite en esta alfa. El maestro exportado contiene version y doc; el historial y la biblioteca completa permiten preservar el identificador de versión. Las pruebas nuevas verifican separación de soluciones, cobertura y corrección, no el navegador real. Los originales gráficos se reutilizan cuando están aprobados; si faltan solo borrador.

## Pruebas objetivas (alfa 0.10.0)

Banco reservado fp360.exam.bank.v1, hasta 1500 preguntas y 2 MiB; 2–6 opciones y una correcta, cuotas por CE, hasta 200 preguntas por intento y 10 intentos. Penalización 0–1 puntos por error, blanco cero, porcentaje no negativo y umbral inclusivo. Selección reproducible individual por versión, código, ámbito e intento, con opciones reordenadas y sin repetición entre intentos del mismo ámbito si se activa y hay preguntas suficientes. Recuperación por un CE: puede compartir preguntas con el examen completo; no hay registro de intentos ni bloqueo cronológico de otros ámbitos. Tiempo orientativo, control docente. El HTML solo contiene las preguntas seleccionadas, no soluciones ni banco completo. Admite blancos y copias verificadas; el corrector independiente verifica estructura, versión y código y calcula resultados por RA/CE. No autentica alumno ni autoría. El banco se almacena por unidad; exporta biblioteca completa para preservar versiones y corregir entregas anteriores. El maestro JSON individual se puede leer como borrador, Guardar crea otra versión. Los resultados son provisionales; no aplica ponderaciones oficiales ni almacena entregas. Sin SCORM evaluable todavía. Ejemplo ficticio examples/exam-bank.json.
