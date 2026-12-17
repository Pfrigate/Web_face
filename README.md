# Recortador de cara 3:4

Versión web del recortador de `main_cv.py`. Superpone la plantilla de guías 3:4 y exporta el recorte en JPEG, con un mínimo de 480×640. Todo se procesa en el navegador.

Hay dos páginas:

| Página | URL | Qué hace |
|---|---|---|
| **Manual** | `https://…:5173/` | Plantilla fija, sin detección de cara. El recuadro se coloca a mano y se captura cuando quieras. No descarga MediaPipe. |
| **Con detección** | `https://…:5173/auto.html` | Detecta la cara (MediaPipe, `blaze_face_short_range`), propone el recuadro y valida la posición en vivo. |

## Instalación

```bash
npm install          # al terminar, copia el wasm de MediaPipe a public/mediapipe/wasm y descarga el modelo
npm run dev          # https://localhost:5173 (manual) y https://localhost:5173/auto.html (con detección)
npm test             # tests de geometría (Vitest)
npm run build        # genera las dos páginas estáticas en dist/
```

**Modelo (solo para `auto.html`).** La página manual no lo necesita. `npm install` intenta descargar el modelo a `public/models/blaze_face_short_range.tflite`. Si la red lo bloquea (proxy o inspección TLS), descárgalo a mano y guárdalo con ese nombre:
<https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite>.
También puedes reintentar con `npm run setup:assets`. Una vez en `public/`, la app no usa ningún CDN.

## Probar desde el celular

La cámara solo funciona por HTTPS o en `localhost`. Vite sirve por HTTPS con un certificado autofirmado (`@vitejs/plugin-basic-ssl`) y queda accesible desde la red local.

1. Ejecuta `npm run dev` y copia la URL de **Network** que aparece, por ejemplo `https://192.168.1.20:5173`.
2. Conecta el celular a la **misma red Wi-Fi** y abre esa URL.
3. Acepta la advertencia del certificado:
   - **Chrome (Android):** «Avanzado» → «Continuar».
   - **Safari (iOS):** «Mostrar detalles» → «visitar este sitio web».
4. Si no carga, revisa que el firewall de Windows permita Node.js en redes privadas.

## Uso de la versión manual (`/`)

- **Foto:** arrastra o elige una imagen. Aparece un recuadro 3:4 centrado (78 % de la imagen, como el modo manual de Python, llevado a 480×640 si hace falta). Muévelo y redimensiónalo a mano; «Centrar recuadro» lo vuelve a colocar.
- **Webcam:** usa la misma plantilla fija, centrada y lo más grande posible en el alto. «Capturar» está siempre disponible, salvo que la cámara no alcance 480×640. La plantilla no cambia de color porque no hay validación.
- Mover/redimensionar, resolución de la webcam, espejo y exportación funcionan igual que en la versión con detección (ver abajo).

## Uso de la versión con detección (`/auto.html`)

- **Foto:** arrastra o elige una imagen; se respeta la orientación EXIF. La app propone un recuadro a partir de la cara, que puedes mover (arrastrando) y redimensionar (desde las esquinas). También puedes usar las flechas y las teclas `+`/`−`. El recuadro mantiene 3:4, no baja de 480×640 y no sale de la imagen.
- **Rotar (ambas versiones):** antes de recortar, la imagen (subida o capturada) se puede girar con «↺ 90°» / «↻ 90°» y enderezar con el deslizante de ángulo fino (−45° a +45°). Con ángulo fino, la imagen se agranda para entrar completa y las esquinas vacías quedan en blanco. El recuadro sigue a la misma zona de la foto. En `auto.html` la cara se vuelve a detectar al soltar el deslizante o al girar 90°, y en los giros de 90° se aplica el recuadro automático. En celulares con fotos muy grandes, el navegador puede no poder crear la imagen girada (iOS limita los lienzos a ~16 Mpx); en ese caso se muestra un aviso. Los límites están en `ROTATION` ([src/config.js](src/config.js)).
- **Zoom (ambas versiones):** en el editor, la rueda del mouse (o el gesto de pellizcar en el trackpad) acerca y aleja la imagen sobre el punto del cursor. También están los botones −/+ y «Ajustar a la vista», y la tecla `0`. Con zoom, arrastrar fuera del recuadro desplaza la vista. El zoom solo cambia la vista: las coordenadas siguen en píxeles nativos y el JPEG sale igual. Los límites están en `ZOOM` ([src/config.js](src/config.js)).
- **Webcam:** usa un recuadro fijo centrado (el más grande que cabe en el alto). La plantilla se pone verde cuando la cara cumple las tolerancias y solo entonces se habilita «Capturar»; «Forzar captura» lo salta. La vista previa se muestra en espejo, pero la captura y las coordenadas no.
- **Resolución de la webcam:** por defecto se pide la **máxima** de la cámara. Se abre pidiendo hasta 4K y luego se sube al alto máximo que informa `getCapabilities()`; Firefox no lo soporta y se queda con lo más cercano a 4K. El selector permite bajar a 1920×1080 o 1280×720 si la cámara pierde fps a resolución máxima. Los presets están en `CAMERA_RESOLUTIONS` ([src/config.js](src/config.js)).
- **Exportar (ambas versiones):** siempre un JPEG de exactamente 480×640 a calidad 100 %, sin las líneas de la plantilla. Si el recorte es más grande, se reduce a 480×640; si la imagen no llega a 480×640, no se puede exportar. Las dimensiones están en `EXACT_EXPORT` y la calidad en `JPEG.quality` ([src/config.js](src/config.js)). `exportCrop()` en [src/exporter.js](src/exporter.js) devuelve un `Blob`, listo para subirlo a un servidor más adelante.

## Plantilla y validación

Todos los porcentajes, colores y tamaños están en [src/config.js](src/config.js) y son fracciones del recuadro.

| Línea | Posición | Color |
|---|---|---|
| Tolerancias verticales | 20 % / 80 % | blanco |
| Guías verticales | 25 % / 75 % | celeste `rgb(0,200,255)` |
| Centro vertical | 50 % | celeste claro `rgb(100,220,255)` |
| Guía superior / inferior | 40 % / 50 % | celeste |
| Línea central horizontal (`cy55`) | 45 % | celeste claro |

La cara es válida cuando:
- su borde izquierdo está entre el 20 % y el 25 % del recuadro;
- su borde derecho está entre el 75 % y el 80 %;
- la **línea de los ojos** está entre el 40 % y el 50 %. Lo ideal es el 45 %, la intersección de las líneas centrales.

La línea de los ojos es el promedio de los dos keypoints de ojos de MediaPipe. Si el detector no diera keypoints, se usa el centro de la caja como respaldo. En la vista se dibujan los ojos como dos puntos unidos por una línea.

## Diferencias con `main_cv.py`

- **Recuadro automático:** usa `ancho = ancho_cara / 0.5`, con la cara centrada al 50 % en horizontal y **los ojos** al 45 % en vertical. Python usa `alto = 2.5 × alto_cara` y coloca el punto al 45 % de la caja de la cara en el **50 %** del recuadro. Con eso el centro de la cara queda al ~52 %, fuera de la tolerancia del 40–50 %. Además, el 2.5 estaba calibrado para las cajas de Haar.
- **Mínimo:** 480 de ancho × 640 de alto. En Python está invertido (`MIN_MASCARA_ANCHO = 640`, `MIN_MASCARA_ALTO = 480`).
- **Validación de posición:** Python no la tenía; solo comprobaba el tamaño y si el recuadro se salía del frame.
- **Recorte sin espejar:** Python guardaba el recorte espejado.
- **Nombres de las guías:** en Python están invertidos (`bottom_guide` = 40 %). Aquí se llaman `topGuide` (40 %) y `bottomGuide` (50 %).
- **Píxeles de las guías:** se replica la aritmética entera de Python (`guidePixels`). En tamaños donde el porcentaje no da un entero, la línea puede desviarse hasta ~1,8 px del valor exacto, igual que en Python. Los tests lo comprueban con valores generados por el propio Python.

## Tests

[tests/fixtures/python_guides.json](tests/fixtures/python_guides.json) se genera ejecutando el `dibujar_mascara` real de `main_cv.py` y registrando cada `cv2.line`. Para regenerarlo:

```bash
D:/w_space/python/webcam_face/.venv/Scripts/python.exe scripts/gen_python_fixtures.py D:/w_space/python/webcam_face/main_cv.py tests/fixtures/python_guides.json
```

## Estructura

```
src/config.js        constantes (porcentajes, colores, mínimo, cámara, JPEG)
src/geometry.js      funciones puras: guías, recuadro desde la cara, validación, mover/redimensionar
src/messages.js      textos de las indicaciones
src/detector.js      MediaPipe Face Detector (IMAGE / VIDEO)
src/camera.js        getUserMedia, selector de cámara, errores de permisos
src/image-loader.js  carga con orientación EXIF y captura de frames
src/overlay.js       dibujo de la máscara y la plantilla (canvas a resolución nativa)
src/editor.js        mover y redimensionar el recuadro, zoom
src/rotation.js      girar la imagen (90° y ángulo fino) y sus controles
src/exporter.js      exportCrop() → Blob JPEG
src/main.js          interfaz con detección (auto.html)
src/manual.js        interfaz manual (index.html); no importa detector.js
index.html           página manual
auto.html            página con detección
```
