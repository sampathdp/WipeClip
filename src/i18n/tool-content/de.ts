import type { ToolContentSet } from "./types";

const de: ToolContentSet = {
  removeBackground: {
    answer:
      "Um den Hintergrund eines Bildes zu entfernen, laden Sie eine JPG-, PNG- oder WebP-Datei (bis 25 MB) hoch: WipeClip erkennt das Motiv und liefert ein transparentes PNG, ganz ohne manuelles Freistellen. Eine verkleinerte Freistellung pro Tag ist ohne Konto kostenlos.",
    compare: {
      title: "Freistellen, zuschneiden oder weichzeichnen?",
      head: ["Methode", "Was mit dem Hintergrund passiert", "Sinnvoll für"],
      rows: [
        ["Hintergrund entfernen (dieses Tool)", "Er verschwindet, Sie erhalten ein transparentes PNG", "Produktfotos, Profilbilder, Folien, Sticker"],
        ["Zuschneiden", "Nur der Bereich außerhalb des Rechtecks fällt weg, der Hintergrund am Motiv bleibt", "Das Motiv füllt das Bild schon aus und der Rest stört nicht"],
        ["Hintergrund weichzeichnen", "Er bleibt, nur unscharf", "Kontext zeigen und trotzdem das Motiv betonen"],
        ["Manuell im Bildbearbeitungsprogramm", "Sie ziehen die Kontur selbst", "Schwierige Kanten bei einem wichtigen Bild, wenn Zeit da ist"],
      ],
    },
    useCases: {
      title: "Wofür ein transparentes PNG taugt",
      items: [
        { title: "Produktbilder", text: "Stellen Sie den Artikel für Shop oder Kleinanzeige auf Weiß oder eine Farbfläche." },
        { title: "Profil- und Bewerbungsfotos", text: "Ersetzen Sie einen unruhigen Hintergrund in Ihrem Dokument durch eine beliebige Farbe." },
        { title: "Präsentationen und Dokumente", text: "Setzen Sie das Motiv ohne Rahmenkasten auf eine Folie." },
        { title: "Sticker und Vorschaubilder", text: "Legen Sie die Freistellung über ein anderes Bild oder eine Überschrift." },
      ],
    },
    limits: {
      title: "Wo das Tool an Grenzen stößt",
      items: [
        "Haare, Fell, Glas und Rauch können feine Details verlieren oder einen leichten Saum behalten.",
        "Ein Motiv in ähnlicher Farbe wie der Hintergrund ist schwerer zu trennen.",
        "Bei einfarbigem Hintergrund kann eine vom Motiv ganz umschlossene Fläche (etwa zwischen Arm und Körper) stehen bleiben.",
        "Es gibt keinen Pinsel zum Nachbessern.",
        "Bilder über 25 MB oder mit mehr als 6.000 Pixeln an der längsten Seite werden abgelehnt.",
      ],
    },
    next: { text: "Wirkt das freigestellte Motiv etwas weich?", path: "/sharpen-image", label: "Bild schärfen" },
    faqs: [
      {
        q: "Wie mache ich aus einem JPG ein transparentes PNG?",
        a: "JPG hochladen, Vorschau auf dem Schachbrettmuster prüfen und herunterladen: Das Ergebnis ist ein PNG mit Transparenz. Hat Ihr Bild schon einen transparenten Hintergrund, bleibt er erhalten und nur die Kanten werden gesäubert.",
      },
      {
        q: "Geht auch ein weißer statt eines transparenten Hintergrunds?",
        a: "Das Tool liefert ein transparentes PNG. Für Weiß legen Sie es in einem beliebigen Programm auf eine weiße Ebene oder Folie.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Um ein unscharfes Bild online zu schärfen, laden Sie es hoch, wählen Leicht, Standard oder Stark und laden das Ergebnis herunter. Das Schärfen verstärkt vorhandene Kanten; verlorene Details eines stark verwackelten Fotos kann es nicht wiederherstellen. Ein verkleinertes Foto pro Tag ist ohne Konto kostenlos.",
    compare: {
      title: "Schärfen, hochskalieren oder neu fotografieren?",
      head: ["Methode", "Was sie tut", "Geeignet für"],
      rows: [
        ["Online schärfen (dieses Tool)", "Hebt den Kantenkontrast in drei Stufen an und lässt glatte Flächen weitgehend in Ruhe", "Schnelle Korrektur ohne Installation"],
        ["Unscharf maskieren im Bildprogramm", "Sie stellen Stärke, Radius und Schwellenwert selbst ein", "Feine Kontrolle bei einem wichtigen Bild"],
        ["Hochskalieren", "Fügt Pixel hinzu und vergrößert das Bild", "Großformatdruck; dieses Tool skaliert nicht hoch"],
        ["Neu fotografieren", "Erfasst echte Details", "Stark verwackelt oder falsch fokussiert"],
      ],
    },
    useCases: {
      title: "Wann das Schärfen hilft",
      items: [
        { title: "Verkleinerte Fotos", text: "Beim Verkleinern werden Kanten oft weich; Schärfen zeichnet sie wieder nach." },
        { title: "Bilder aus Messengern", text: "Ein komprimiertes Foto wirkt mit der Stufe Leicht weniger flau." },
        { title: "Dokumente und Screenshots", text: "Buchstabenkanten bekommen mehr Kontrast." },
        { title: "Produktfotos", text: "Material und Konturen kommen in der Anzeige besser heraus." },
      ],
    },
    limits: {
      title: "Was Schärfen nicht kann",
      items: [
        "Verwacklung oder Fehlfokus beheben: Ein stark unscharfes Bild überfordert das Tool.",
        "Die Auflösung erhöhen: Die Maße bleiben gleich.",
        "Jede Nebenwirkung vermeiden: Bei Rauschen oder starker Kompression können Fehler deutlicher werden, besonders bei Stark.",
        "Das Ergebnis ist ein PNG und kann größer sein als das ursprüngliche JPG.",
        "Upload-Grenzen: 25 MB und 6.000 Pixel an der längsten Seite.",
      ],
    },
    next: { text: "Möchten Sie danach das Motiv freistellen?", path: "/remove-background", label: "Hintergrund vom Foto entfernen" },
    faqs: [
      {
        q: "Wie bekomme ich ein verschwommenes Foto scharf?",
        a: "Ist es nur etwas weich, bringen Standard oder Stark die Kanten zurück. Ist das Motiv durch Bewegung oder falschen Fokus nicht erkennbar, hilft kein Schärfen: Fotografieren Sie neu oder suchen Sie die Originaldatei.",
      },
      {
        q: "Wird unscharfer Text damit lesbar?",
        a: "Leicht weicher Text gewinnt Kontrast und liest sich angenehmer. Buchstaben, die nicht mehr zu unterscheiden sind, werden nicht rekonstruiert.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Um ein Standbild aus einem Video zu speichern, öffnen Sie die Datei hier, springen an die gewünschte Stelle und sichern sie als PNG. Ihr Browser liest das Video selbst, es wird nie hochgeladen. Ein verkleinerter Download pro Tag ist kostenlos; die volle Auflösung entspricht der des Videos.",
    compare: {
      title: "Standbild extrahieren oder Screenshot machen?",
      head: ["Methode", "Auflösung", "Zu beachten"],
      rows: [
        ["Standbild-Tool (dieses Tool)", "Die des Videos", "Ihr Browser muss das Format abspielen können"],
        ["Screenshot", "Die des angezeigten Bildschirmbereichs", "Bedienelemente und Skalierung können mit im Bild landen"],
        ["Export aus einem Videoschnittprogramm", "Die des Projekts", "Installation und Projekt nötig"],
      ],
    },
    useCases: {
      title: "Wofür ein Standbild aus dem Video nützt",
      items: [
        { title: "Vorschau- und Titelbilder", text: "Wählen Sie den aussagekräftigsten Moment Ihres Clips." },
        { title: "Fotos aus eigenen Aufnahmen", text: "Halten Sie eine Erinnerung oder ein gefilmtes Produkt fest, ohne fotografiert zu haben." },
        { title: "Dokumentation", text: "Frieren Sie den genauen Schritt einer Vorführung oder eines Fehlers ein." },
        { title: "Bildreferenzen", text: "Speichern Sie einen Bildausschnitt für den nächsten Dreh." },
      ],
    },
    limits: {
      title: "Gut zu wissen",
      items: [
        "Es funktionieren nur Formate, die Ihr Browser dekodieren kann, meist MP4 und WebM. Manche MOV-, MKV- oder HEVC-Dateien lassen sich nicht öffnen.",
        "Das Video darf höchstens 500 MB groß sein.",
        "Das Standbild ist nicht schärfer als das Video: Bewegungsunschärfe an dieser Stelle bleibt.",
        "Bilder werden einzeln erfasst; einen automatischen Export aller Einzelbilder gibt es nicht.",
      ],
    },
    next: { text: "Ist das Standbild etwas weich?", path: "/sharpen-image", label: "Standbild schärfen" },
    faqs: [
      {
        q: "Warum ist mein Standbild unscharf?",
        a: "Videos haben bei schnellen Bewegungen oft Bewegungsunschärfe. Wählen Sie einen ruhigeren Moment ein paar Bilder früher oder später und schärfen Sie bei Bedarf leicht nach.",
      },
      {
        q: "Kann ich ein Bild aus einem Video ohne Programm speichern?",
        a: "Ja. Das Tool läuft vollständig im Browser, am Rechner oder Smartphone, ohne Installation.",
      },
    ],
  },
};

export default de;
