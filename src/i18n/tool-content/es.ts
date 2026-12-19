import type { ToolContentSet } from "./types";

const es: ToolContentSet = {
  removeBackground: {
    answer:
      "Para quitar el fondo y obtener un PNG, sube una imagen JPG, PNG o WebP (hasta 25 MB): WipeClip detecta el sujeto y te devuelve un PNG transparente, sin recortar a mano. Un recorte en tamaño reducido es gratis cada día, sin cuenta.",
    compare: {
      title: "¿Quitar el fondo, recortar o desenfocar?",
      head: ["Método", "Qué pasa con el fondo", "Cuándo usarlo"],
      rows: [
        ["Quitar el fondo (esta herramienta)", "Desaparece: obtienes un PNG transparente", "Fichas de producto, fotos de perfil, diapositivas, stickers"],
        ["Recortar (crop)", "Solo se elimina lo que queda fuera del rectángulo; el fondo junto al sujeto sigue ahí", "El sujeto ya llena el encuadre y el fondo no molesta"],
        ["Desenfocar el fondo", "Sigue presente, solo suavizado", "Conservar el contexto y dirigir la mirada al sujeto"],
        ["Recorte manual en un editor de fotos", "Trazas el contorno tú mismo", "Bordes complejos en una imagen importante, con tiempo de sobra"],
      ],
    },
    useCases: {
      title: "Para qué sirve un PNG sin fondo",
      items: [
        { title: "Fichas de producto", text: "Coloca el artículo sobre un fondo blanco o liso para una tienda o un anuncio." },
        { title: "Fotos de perfil y currículum", text: "Sustituye un fondo recargado por el color que quieras en tu documento." },
        { title: "Presentaciones y documentos", text: "Inserta el sujeto en una diapositiva sin un rectángulo alrededor." },
        { title: "Stickers y miniaturas", text: "Superpón el recorte sobre otra imagen o un título." },
      ],
    },
    limits: {
      title: "Lo que la herramienta hace peor",
      items: [
        "Pelo, pelaje, cristal o humo: se pueden perder detalles finos o quedar un leve borde.",
        "Un sujeto del mismo color que el fondo es más difícil de separar.",
        "Sobre un fondo liso, una zona de fondo totalmente rodeada por el sujeto (entre un brazo y el cuerpo, por ejemplo) puede quedarse.",
        "No hay pincel para corregir el resultado a mano.",
        "Las imágenes de más de 25 MB o de más de 6000 píxeles de lado se rechazan.",
      ],
    },
    next: { text: "¿El recorte se ve algo suave?", path: "/sharpen-image", label: "Aclara y enfoca la imagen" },
    faqs: [
      {
        q: "¿Cómo quito el fondo a un PNG o JPG y lo dejo transparente?",
        a: "Sube el archivo, revisa el recorte sobre el damero y descárgalo: obtienes un PNG con transparencia. Si tu imagen ya tiene fondo transparente, la herramienta lo conserva y solo limpia los bordes.",
      },
      {
        q: "¿Puedo poner un fondo blanco en lugar del transparente?",
        a: "La herramienta entrega un PNG transparente. Para un fondo blanco, coloca ese PNG sobre una capa o una diapositiva blanca en cualquier programa.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Para aclarar una imagen borrosa online, súbela, elige la intensidad Suave, Estándar o Fuerte y descarga el resultado. La herramienta refuerza los bordes que ya existen en la foto: no reconstruye detalles perdidos por un desenfoque fuerte. Una foto en tamaño reducido es gratis cada día, sin cuenta.",
    compare: {
      title: "¿Enfocar, ampliar o repetir la foto?",
      head: ["Método", "Qué hace", "Para qué caso"],
      rows: [
        ["Enfocar online (esta herramienta)", "Aumenta el contraste de los bordes en tres intensidades, sin apenas tocar las zonas lisas", "Un arreglo rápido sin instalar programas"],
        ["Máscara de enfoque en un editor", "Ajustas tú cantidad, radio y umbral", "Control fino sobre una imagen importante"],
        ["Ampliar (upscaling)", "Añade píxeles para hacer la imagen más grande", "Imprimir en grande; esta herramienta no amplía"],
        ["Repetir la foto", "Capta detalle real", "Foto muy borrosa o desenfocada"],
      ],
    },
    useCases: {
      title: "Cuándo ayuda enfocar una imagen",
      items: [
        { title: "Fotos redimensionadas", text: "Al reducir una imagen los bordes suelen quedar blandos; el enfoque los marca de nuevo." },
        { title: "Fotos recibidas por mensajería", text: "Una imagen comprimida se ve menos apagada con la intensidad Suave." },
        { title: "Documentos y capturas de pantalla", text: "Los bordes de las letras ganan contraste." },
        { title: "Fotos de productos", text: "Texturas y aristas destacan más en un anuncio." },
      ],
    },
    limits: {
      title: "Lo que el enfoque no puede hacer",
      items: [
        "Arreglar una foto movida o desenfocada: recuperar una imagen muy borrosa está fuera del alcance de esta herramienta.",
        "Subir la resolución: el resultado mantiene las mismas dimensiones.",
        "Evitar todo efecto secundario: en imágenes con ruido o muy comprimidas, los defectos pueden notarse más, sobre todo en Fuerte.",
        "El resultado es un PNG, a veces más pesado que el JPG original.",
        "Límites de subida: 25 MB y 6000 píxeles de lado.",
      ],
    },
    next: { text: "¿Quieres aislar al sujeto después?", path: "/remove-background", label: "Quita el fondo de la foto" },
    faqs: [
      {
        q: "¿Cómo aclaro una foto borrosa?",
        a: "Si la foto solo está un poco blanda, Estándar o Fuerte devuelven relieve a los bordes. Si el sujeto no se distingue por movimiento o mal enfoque, ningún enfoque lo recupera: conviene repetir la foto o buscar el archivo original.",
      },
      {
        q: "¿Se puede hacer legible un texto borroso?",
        a: "Un texto ligeramente suave gana contraste y se lee mejor. Las letras que ya no se distinguen no se reconstruyen.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Para sacar una foto de un video, abre el archivo aquí, ve al momento que quieres y guárdalo como PNG. El video lo lee tu propio navegador y nunca se sube. Una descarga en tamaño reducido es gratis cada día; la resolución completa es la del video.",
    compare: {
      title: "¿Extraer el fotograma o hacer una captura de pantalla?",
      head: ["Método", "Resolución que obtienes", "Ten en cuenta"],
      rows: [
        ["Extraer el fotograma (esta herramienta)", "La del video", "El formato debe poder reproducirlo tu navegador"],
        ["Captura de pantalla", "La del área mostrada en tu pantalla", "Pueden colarse los controles del reproductor y el escalado"],
        ["Exportar desde un editor de video", "La del proyecto", "Hay que instalar el programa y crear un proyecto"],
      ],
    },
    useCases: {
      title: "Para qué sacar una imagen de un video",
      items: [
        { title: "Miniaturas y portadas", text: "Elige el instante más expresivo de tu clip." },
        { title: "Fotos a partir de tus videos", text: "Recupera un recuerdo o un producto grabado sin haber hecho la foto." },
        { title: "Documentación", text: "Congela el paso exacto de una demostración o de un error." },
        { title: "Referencias visuales", text: "Guarda un encuadre para repetirlo en la próxima grabación." },
      ],
    },
    limits: {
      title: "Límites que conviene saber",
      items: [
        "Solo funcionan los formatos que tu navegador puede decodificar, normalmente MP4 y WebM. Algunos archivos MOV, MKV o HEVC no se abren.",
        "El video no puede superar los 500 MB.",
        "La imagen no es más nítida que el video: el desenfoque de movimiento de ese instante se mantiene.",
        "Los fotogramas se extraen de uno en uno: no hay exportación automática de todos.",
      ],
    },
    next: { text: "¿El fotograma se ve blando?", path: "/sharpen-image", label: "Aclara y enfoca la imagen" },
    faqs: [
      {
        q: "¿Por qué el fotograma sale borroso?",
        a: "Los videos suelen tener desenfoque de movimiento en plena acción. Elige un instante más quieto, unos fotogramas antes o después, y enfoca ligeramente si hace falta.",
      },
      {
        q: "¿Puedo sacar una foto de un video sin programas?",
        a: "Sí. La herramienta funciona por completo en el navegador, en ordenador o móvil, sin instalar nada.",
      },
    ],
  },
};

export default es;
