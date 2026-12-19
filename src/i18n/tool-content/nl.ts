import type { ToolContentSet } from "./types";

const nl: ToolContentSet = {
  removeBackground: {
    answer:
      "Wil je de achtergrond van een afbeelding verwijderen, upload dan een JPG, PNG of WebP (tot 25 MB): WipeClip herkent het onderwerp en geeft je een transparante PNG terug, zonder handmatig uitknippen. Eén verkleinde uitsnede per dag is gratis, zonder account.",
    compare: {
      title: "Achtergrond verwijderen, bijsnijden of vervagen?",
      head: ["Methode", "Wat er met de achtergrond gebeurt", "Handig voor"],
      rows: [
        ["Achtergrond verwijderen (deze tool)", "Verdwijnt: je krijgt een transparante PNG", "Productfoto's, profielfoto's, dia's, stickers"],
        ["Bijsnijden", "Alleen wat buiten de rechthoek valt gaat weg, de achtergrond rond het onderwerp blijft", "Het onderwerp vult het beeld al en de achtergrond stoort niet"],
        ["Achtergrond vervagen", "Blijft staan, alleen zachter", "Context houden en toch het onderwerp benadrukken"],
        ["Handmatig selecteren in een fotobewerker", "Je trekt de rand zelf", "Lastige randen bij één belangrijke foto, als je tijd hebt"],
      ],
    },
    useCases: {
      title: "Waar een transparante PNG goed voor is",
      items: [
        { title: "Productpagina's", text: "Zet het artikel op wit of een effen kleur voor een webshop of advertentie." },
        { title: "Profielfoto's en cv's", text: "Vervang een drukke achtergrond in je document door elke gewenste kleur." },
        { title: "Presentaties en documenten", text: "Plaats het onderwerp op een dia zonder kader eromheen." },
        { title: "Stickers en miniaturen", text: "Leg de uitsnede over een andere foto of een kop." },
      ],
    },
    limits: {
      title: "Waar de tool moeite mee heeft",
      items: [
        "Haar, vacht, glas en rook kunnen fijne details verliezen of een lichte rand houden.",
        "Een onderwerp met bijna dezelfde kleur als de achtergrond is lastiger los te maken.",
        "Bij een effen achtergrond kan een stuk dat volledig door het onderwerp wordt omsloten (bijvoorbeeld tussen arm en lichaam) blijven staan.",
        "Er is geen penseel om het resultaat zelf bij te werken.",
        "Afbeeldingen groter dan 25 MB of met meer dan 6.000 pixels aan de langste zijde worden geweigerd.",
      ],
    },
    next: { text: "Lijkt de uitsnede wat zacht?", path: "/sharpen-image", label: "Maak de foto scherper" },
    faqs: [
      {
        q: "Hoe maak ik van een JPG een transparante PNG?",
        a: "Upload de JPG, controleer het voorbeeld op het dambordpatroon en download: het resultaat is een PNG met transparantie. Heeft je afbeelding al een transparante achtergrond, dan blijft die behouden en worden alleen de randen opgeschoond.",
      },
      {
        q: "Kan ik een witte in plaats van een transparante achtergrond krijgen?",
        a: "De tool levert een transparante PNG. Voor wit leg je die in een willekeurig programma op een witte laag of dia.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Een foto online scherper maken doe je zo: upload hem, kies Licht, Standaard of Sterk en download het resultaat. De tool versterkt randen die al in de foto zitten; details die door zware onscherpte verloren zijn, komen niet terug. Eén verkleinde foto per dag is gratis, zonder account.",
    compare: {
      title: "Verscherpen, vergroten of opnieuw fotograferen?",
      head: ["Methode", "Wat het doet", "Geschikt voor"],
      rows: [
        ["Online verscherpen (deze tool)", "Verhoogt het randcontrast in drie sterktes en laat egale vlakken grotendeels met rust", "Een snelle oplossing zonder software te installeren"],
        ["Onscherp masker in een fotobewerker", "Je stelt zelf hoeveelheid, straal en drempel in", "Fijne controle over een belangrijke foto"],
        ["Vergroten (upscaling)", "Voegt pixels toe voor een groter beeld", "Groot afdrukken; deze tool vergroot niet"],
        ["Opnieuw fotograferen", "Legt echt detail vast", "Sterk bewogen of verkeerd scherpgesteld"],
      ],
    },
    useCases: {
      title: "Wanneer verscherpen helpt",
      items: [
        { title: "Verkleinde foto's", text: "Bij verkleinen worden randen vaak zacht; verscherpen zet ze weer aan." },
        { title: "Foto's uit chatapps", text: "Een gecomprimeerde foto oogt minder vlak op de stand Licht." },
        { title: "Documenten en schermafbeeldingen", text: "Letterranden krijgen meer contrast." },
        { title: "Productfoto's", text: "Materiaal en randen komen beter uit in een advertentie." },
      ],
    },
    limits: {
      title: "Wat verscherpen niet kan",
      items: [
        "Bewegingsonscherpte of foute scherpstelling herstellen: een erg wazige foto gaat de tool te boven.",
        "De resolutie verhogen: de afmetingen blijven gelijk.",
        "Elk neveneffect voorkomen: bij ruis of sterke compressie kunnen foutjes meer opvallen, vooral op Sterk.",
        "Het resultaat is een PNG en kan groter zijn dan de oorspronkelijke JPG.",
        "Uploadlimieten: 25 MB en 6.000 pixels aan de langste zijde.",
      ],
    },
    next: { text: "Daarna het onderwerp uitknippen?", path: "/remove-background", label: "Verwijder de achtergrond van de foto" },
    faqs: [
      {
        q: "Hoe maak ik een wazige foto scherp?",
        a: "Is hij alleen wat zacht, dan geven Standaard of Sterk de randen weer definitie. Is het onderwerp onherkenbaar door beweging of foute scherpstelling, dan helpt geen verscherping: maak een nieuwe foto of zoek het originele bestand.",
      },
      {
        q: "Wordt wazige tekst leesbaar?",
        a: "Licht zachte tekst krijgt meer contrast en leest prettiger. Letters die niet meer te onderscheiden zijn, worden niet gereconstrueerd.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Om een foto uit een video te halen, open je het bestand hier, ga je naar het gewenste moment en sla je het op als PNG. Je eigen browser leest de video, die nooit wordt geüpload. Eén verkleinde download per dag is gratis; de volle resolutie is die van de video.",
    compare: {
      title: "Beeld uit video halen of een schermafbeelding maken?",
      head: ["Methode", "Resolutie", "Let op"],
      rows: [
        ["Frame-tool (deze tool)", "Die van de video", "Je browser moet het formaat kunnen afspelen"],
        ["Schermafbeelding", "Die van het getoonde schermgebied", "Bedieningsknoppen en schaling kunnen meekomen"],
        ["Exporteren uit een videobewerker", "Die van het project", "Installatie en een project nodig"],
      ],
    },
    useCases: {
      title: "Waarom een beeld uit een video halen",
      items: [
        { title: "Miniaturen en omslagen", text: "Kies het sprekendste moment van je clip." },
        { title: "Foto's uit eigen opnames", text: "Bewaar een herinnering of gefilmd product dat je niet gefotografeerd hebt." },
        { title: "Documentatie", text: "Zet de precieze stap van een demo of een fout stil." },
        { title: "Beeldreferentie", text: "Bewaar een compositie voor de volgende opname." },
      ],
    },
    limits: {
      title: "Goed om te weten",
      items: [
        "Alleen formaten die je browser kan decoderen werken, meestal MP4 en WebM. Sommige MOV-, MKV- of HEVC-bestanden openen niet.",
        "De video mag maximaal 500 MB zijn.",
        "Het beeld is niet scherper dan de video: bewegingsonscherpte op dat moment blijft.",
        "Beelden leg je één voor één vast; automatisch alle frames exporteren kan niet.",
      ],
    },
    next: { text: "Is het beeld wat zacht?", path: "/sharpen-image", label: "Verscherp het vastgelegde beeld" },
    faqs: [
      {
        q: "Waarom is mijn vastgelegde beeld wazig?",
        a: "Video's hebben bij snelle actie vaak bewegingsonscherpte. Kies een rustiger moment een paar frames eerder of later en verscherp eventueel licht.",
      },
      {
        q: "Kan ik zonder programma een foto uit een video halen?",
        a: "Ja. De tool draait volledig in de browser, op computer of telefoon, zonder installatie.",
      },
    ],
  },
};

export default nl;
