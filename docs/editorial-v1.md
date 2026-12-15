# Contrato editorial FP360 v1

Formato UTF-8 JSON, un objeto por documento. El importador admite un bloque de código JSON único, sin texto externo. Campos obligatorios y sin campos adicionales.

- schema: fp360.editorial.v1
- type: manual, guide, activities, solutions, case, unit_plan, presentation, infographic
- audience: alumnado para manual, activities, case, presentation, infographic; profesorado para guide, solutions, unit_plan
- module, unit, title: texto no vacío, hasta 250 caracteres. Módulo y unidad coinciden con la configuración activa antes de guardar.
- criteria: lista de objetos {id, text}, hasta 120, identificadores únicos (50 caracteres) y texto literal (3000). Vacía si no se han aportado criterios oficiales.
- sections: entre 1 y 80 objetos {title, criteria, blocks}. criteria contiene identificadores declarados, sin duplicados. blocks contiene entre 1 y 120 bloques, máximo 500 por documento.

| kind | Otros campos obligatorios | Límites |
|---|---|---|
| paragraph | text | 12000 caracteres |
| list | items | 1–100 textos, 3000 caracteres por elemento |
| callout | title, text | título 200, texto 10000 |
| table | headers, rows | 1–8 columnas, 1–150 filas, celdas de texto hasta 3000 caracteres, filas de longitud idéntica |
| image | asset, alt, caption | nombre local PNG/JPG/JPEG/WEBP sin rutas, alt obligatorio, caption puede estar vacío |

No se incluyen estilos, código ejecutable, URLs remotas ni imágenes binarias. Los contenidos textuales se muestran con textContent y no se interpretan como HTML. El motor local de maquetación futuro recuperará los originales aprobados por el docente; los bloques de imagen de la previsualización son referencias, no pruebas de disponibilidad.

Los CE declarados requieren comprobación curricular y la separación de destinatarios requiere revisión humana. La coincidencia textual con los CE aportados no certifica su oficialidad. Los documentos son borradores, no materiales validados. Tamaño máximo 512 KiB, 30 versiones por unidad. La biblioteca local conserva los documentos y las copias de configuración; los originales binarios se incluyen solo en la copia SQLite completa.

Ejemplo: examples/manual.json.
