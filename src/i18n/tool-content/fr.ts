import type { ToolContentSet } from "./types";

const fr: ToolContentSet = {
  removeBackground: {
    answer:
      "Pour supprimer l'arrière-plan d'une image, envoyez un JPG, un PNG ou un WebP (25 Mo maximum) : WipeClip détecte le sujet et vous rend un PNG transparent, sans détourage à la main. Un détourage en taille réduite est gratuit chaque jour, sans compte.",
    compare: {
      title: "Détourer, recadrer ou flouter : que choisir ?",
      head: ["Méthode", "Ce que devient l'arrière-plan", "Quand l'utiliser"],
      rows: [
        ["Suppression d'arrière-plan (cet outil)", "Retiré : vous obtenez un PNG transparent", "Fiches produit, photos de profil, diapositives, stickers"],
        ["Recadrage", "Seul ce qui dépasse du rectangle disparaît, le fond autour du sujet reste", "Le sujet remplit déjà le cadre et le fond ne gêne pas"],
        ["Flou d'arrière-plan", "Toujours là, simplement adouci", "Garder le contexte tout en attirant l'œil sur le sujet"],
        ["Détourage manuel dans un logiciel photo", "Vous tracez le contour vous-même", "Contours complexes sur une image importante, avec le temps nécessaire"],
      ],
    },
    useCases: {
      title: "À quoi sert un détourage PNG ?",
      items: [
        { title: "Fiches produit", text: "Posez l'objet sur un fond blanc ou uni pour une boutique ou une petite annonce." },
        { title: "Photos de profil et CV", text: "Remplacez un décor chargé par la couleur de votre choix dans votre document." },
        { title: "Présentations et documents", text: "Insérez le sujet sur une diapositive sans rectangle autour de lui." },
        { title: "Stickers et miniatures", text: "Superposez la découpe sur une autre image ou un titre." },
      ],
    },
    limits: {
      title: "Ce que l'outil fait moins bien",
      items: [
        "Cheveux, fourrure, verre ou fumée : des détails fins peuvent disparaître ou garder une légère frange.",
        "Un sujet de la même couleur que le fond est plus difficile à séparer.",
        "Sur un fond uni, une zone de fond totalement entourée par le sujet (entre un bras et le corps, par exemple) peut rester.",
        "Il n'y a pas de pinceau pour corriger le résultat à la main.",
        "Les images de plus de 25 Mo ou de plus de 6 000 pixels de côté sont refusées.",
      ],
    },
    next: { text: "Votre sujet paraît un peu mou après le détourage ?", path: "/sharpen-image", label: "Améliorez la netteté de la photo" },
    faqs: [
      {
        q: "Comment obtenir un PNG transparent à partir d'un JPG ?",
        a: "Envoyez le JPG, attendez l'aperçu sur le damier, puis téléchargez : le fichier obtenu est un PNG avec transparence. Si votre image a déjà un fond transparent, l'outil le conserve et se contente de nettoyer les bords.",
      },
      {
        q: "Peut-on mettre un fond blanc à la place du fond transparent ?",
        a: "L'outil livre un PNG transparent. Pour un fond blanc, placez ce PNG sur un calque ou une diapositive blanche dans n'importe quel logiciel.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Pour améliorer la netteté d'une photo en ligne gratuitement, envoyez-la, choisissez l'intensité Légère, Standard ou Forte, puis téléchargez le résultat. L'outil renforce les contours déjà présents : il ne reconstruit pas les détails perdus par un flou important. Une photo en taille réduite est gratuite chaque jour, sans compte.",
    compare: {
      title: "Netteté, agrandissement ou nouvelle photo ?",
      head: ["Méthode", "Ce qu'elle fait", "Pour quel cas"],
      rows: [
        ["Netteté en ligne (cet outil)", "Renforce le contraste des contours, en trois intensités, en ménageant les aplats", "Une retouche rapide sans installer de logiciel"],
        ["Masque flou dans un logiciel photo", "Vous réglez vous-même gain, rayon et seuil", "Un contrôle précis sur une image importante"],
        ["Agrandissement (upscaling)", "Ajoute des pixels pour une image plus grande", "Imprimer en grand ; cet outil n'agrandit pas"],
        ["Reprendre la photo", "Capte un vrai détail", "Photo très floue ou mise au point ratée"],
      ],
    },
    useCases: {
      title: "Quand la retouche de netteté aide",
      items: [
        { title: "Photos redimensionnées", text: "La réduction d'une image adoucit souvent les contours ; l'accentuation les redessine." },
        { title: "Photos reçues par messagerie", text: "Une image compressée paraît moins molle avec l'intensité Légère." },
        { title: "Documents et captures d'écran", text: "Les bords des lettres gagnent en contraste." },
        { title: "Photos de produits", text: "Matières et arêtes ressortent mieux dans une annonce." },
      ],
    },
    limits: {
      title: "Ce que la netteté ne peut pas faire",
      items: [
        "Corriger un flou de bougé ou une mise au point ratée : déflouter une image très floue est hors de portée de cet outil.",
        "Augmenter la résolution : le résultat garde les mêmes dimensions.",
        "Éviter tout effet secondaire : sur une image bruitée ou très compressée, les défauts peuvent ressortir, surtout en intensité Forte.",
        "Le résultat est un PNG, parfois plus lourd que le JPG d'origine.",
        "Limites d'envoi : 25 Mo et 6 000 pixels de côté.",
      ],
    },
    next: { text: "Besoin d'isoler le sujet ensuite ?", path: "/remove-background", label: "Supprimez l'arrière-plan de la photo" },
    faqs: [
      {
        q: "Comment déflouter une photo ?",
        a: "Si la photo est seulement un peu douce, l'intensité Standard ou Forte redonne du relief aux contours. Si le sujet est illisible à cause d'un bougé ou d'une mauvaise mise au point, aucune accentuation ne le restaurera : il faut reprendre la photo ou retrouver le fichier d'origine.",
      },
      {
        q: "Peut-on rendre lisible un texte flou ?",
        a: "Un texte légèrement doux devient plus contrasté et plus agréable à lire. Des lettres déjà impossibles à distinguer ne seront pas reconstituées.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Pour extraire une image d'une vidéo, ouvrez le fichier ici, placez-vous au moment voulu et enregistrez-le en PNG. La vidéo est lue par votre navigateur et n'est jamais envoyée. Un téléchargement en taille réduite est gratuit chaque jour ; la pleine résolution est celle de la vidéo.",
    compare: {
      title: "Extraction d'image ou capture d'écran ?",
      head: ["Méthode", "Résolution obtenue", "Point d'attention"],
      rows: [
        ["Extraction d'image (cet outil)", "Celle de la vidéo", "Le format doit être lisible par votre navigateur"],
        ["Capture d'écran", "Celle de la zone affichée à l'écran", "Les commandes du lecteur et la mise à l'échelle peuvent s'inviter"],
        ["Export depuis un logiciel de montage", "Celle du projet", "Il faut installer le logiciel et créer un projet"],
      ],
    },
    useCases: {
      title: "Pourquoi extraire une image d'une vidéo",
      items: [
        { title: "Miniatures et couvertures", text: "Choisissez l'instant le plus parlant de votre clip." },
        { title: "Photos tirées de vos vidéos", text: "Récupérez un souvenir ou un produit filmé, sans avoir pris de photo." },
        { title: "Documentation", text: "Figez l'étape exacte d'une démonstration ou d'un bug." },
        { title: "Références visuelles", text: "Gardez un cadrage à reproduire lors du prochain tournage." },
      ],
    },
    limits: {
      title: "Limites à connaître",
      items: [
        "Seuls les formats que votre navigateur sait décoder fonctionnent, en général MP4 et WebM. Certains fichiers MOV, MKV ou HEVC ne s'ouvrent pas.",
        "La vidéo ne doit pas dépasser 500 Mo.",
        "L'image n'est pas plus nette que la vidéo : un flou de mouvement présent dans l'instant choisi reste visible.",
        "Les images s'extraient une par une : il n'y a pas d'export automatique de toutes les images.",
      ],
    },
    next: { text: "L'image extraite manque de relief ?", path: "/sharpen-image", label: "Accentuez la netteté de l'image" },
    faqs: [
      {
        q: "Pourquoi mon image extraite est-elle floue ?",
        a: "Une vidéo contient souvent du flou de mouvement sur les images prises en pleine action. Choisissez un instant plus calme, quelques images avant ou après, puis accentuez légèrement si nécessaire.",
      },
      {
        q: "Peut-on extraire une image d'une vidéo sans logiciel ?",
        a: "Oui. L'outil fonctionne entièrement dans le navigateur, sur ordinateur comme sur mobile, sans rien installer.",
      },
    ],
  },
};

export default fr;
