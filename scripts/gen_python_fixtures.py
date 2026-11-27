"""
Genera tests/fixtures/python_guides.json ejecutando el codigo REAL de main_cv.py.

Extrae con `ast` las funciones calcular_rectangulo_3_4, dibujar_rectangulo_punteado
y dibujar_mascara (sin importar el modulo, que abre Tk y carga la cascada Haar),
las ejecuta con un cv2 que registra cada llamada a cv2.line y guarda la posicion
de las 8 lineas guia de cada recuadro.

Uso (con el venv del proyecto Python, que tiene numpy y opencv):
  D:/w_space/python/webcam_face/.venv/Scripts/python.exe scripts/gen_python_fixtures.py ^
      D:/w_space/python/webcam_face/main_cv.py tests/fixtures/python_guides.json
"""
import ast
import json
import sys
from pathlib import Path

import cv2 as real_cv2
import numpy as np

FUNCIONES = {"calcular_rectangulo_3_4", "dibujar_rectangulo_punteado", "dibujar_mascara"}


class Cv2Grabador:
    def __init__(self):
        self.lineas = []

    def line(self, img, pt1, pt2, color, thickness=1, *args, **kwargs):
        self.lineas.append({"pt1": [int(v) for v in pt1], "pt2": [int(v) for v in pt2],
                            "color_bgr": list(color), "thickness": thickness})
        return real_cv2.line(img, pt1, pt2, color, thickness, *args, **kwargs)

    def __getattr__(self, nombre):
        return getattr(real_cv2, nombre)


def cargar_funciones(ruta_main):
    arbol = ast.parse(Path(ruta_main).read_text(encoding="utf-8"))
    nodos = [n for n in arbol.body if isinstance(n, ast.FunctionDef) and n.name in FUNCIONES]
    faltan = FUNCIONES - {n.name for n in nodos}
    if faltan:
        raise SystemExit(f"No se encontraron en main_cv.py: {faltan}")
    grabador = Cv2Grabador()
    ns = {"cv2": grabador, "np": np}
    exec(compile(ast.Module(body=nodos, type_ignores=[]), ruta_main, "exec"), ns)
    return ns, grabador


def guias_de(ns, grabador, rect):
    x1, y1, x2, y2 = rect
    frame = np.zeros((y2 + 2, x2 + 2, 3), dtype=np.uint8)
    grabador.lineas.clear()
    ns["dibujar_mascara"](frame, rect)
    # Orden en main_cv.py (lineas 239-248): cx, left, right, left_tol, right_tol,
    # cy55, top_guide (50 %), bottom_guide (40 %)
    l = grabador.lineas[:8]
    return {
        "rect": list(rect),
        "vertical": {
            "center": l[0]["pt1"][0],
            "leftGuide": l[1]["pt1"][0],
            "rightGuide": l[2]["pt1"][0],
            "leftTolerance": l[3]["pt1"][0],
            "rightTolerance": l[4]["pt1"][0],
        },
        "horizontal": {
            "centerLine": l[5]["pt1"][1],    # cy55 (45 %)
            "bottomGuide": l[6]["pt1"][1],   # top_guide en Python (50 %)
            "topGuide": l[7]["pt1"][1],      # bottom_guide en Python (40 %)
        },
        "colors_bgr": {
            "center": l[0]["color_bgr"],
            "guide": l[1]["color_bgr"],
            "tolerance": l[3]["color_bgr"],
        },
    }


def main():
    ruta_main, salida = sys.argv[1], sys.argv[2]
    ns, grabador = cargar_funciones(ruta_main)

    rects = []
    # Recuadros que Python usa en webcam (modo manual, scale=0.78) y al 100 %
    for fw, fh in [(640, 480), (1280, 720), (1920, 1080), (720, 1280)]:
        for scale in (0.78, 1.0):
            rects.append(tuple(int(v) for v in ns["calcular_rectangulo_3_4"](fw, fh, scale=scale)))
    # Minimo y tamanos "redondos"
    rects += [(0, 0, 480, 640), (100, 50, 700, 850), (10, 10, 970, 1290)]
    # Tamanos impares / no multiplos, con desplazamiento
    for i, w in enumerate(range(301, 1300, 37)):
        h = round(w * 4 / 3) + (i % 3) - 1
        rects.append((i * 3, i * 5, i * 3 + w, i * 5 + h))

    casos = [guias_de(ns, grabador, r) for r in rects]
    Path(salida).parent.mkdir(parents=True, exist_ok=True)
    Path(salida).write_text(json.dumps({"source": "main_cv.py", "cases": casos}, indent=1), encoding="utf-8")
    print(f"{len(casos)} casos escritos en {salida}")


if __name__ == "__main__":
    main()
