import type { ToolContentSet } from "./types";

const it: ToolContentSet = {
  removeBackground: {
    answer:
      "Per rimuovere lo sfondo da un'immagine, carica un JPG, PNG o WebP (fino a 25 MB): WipeClip riconosce il soggetto e restituisce un PNG trasparente, senza scontornare a mano. Un ritaglio al giorno in dimensioni ridotte è gratuito, senza account.",
    compare: {
      title: "Scontornare, ritagliare o sfocare?",
      head: ["Metodo", "Che fine fa lo sfondo", "Quando usarlo"],
      rows: [
        ["Rimozione dello sfondo (questo strumento)", "Sparisce: ottieni un PNG trasparente", "Schede prodotto, foto profilo, diapositive, sticker"],
        ["Ritaglio", "Va via solo ciò che è fuori dal rettangolo, lo sfondo accanto al soggetto resta", "Il soggetto riempie già l'inquadratura e lo sfondo va bene"],
        ["Sfocatura dello sfondo", "Resta, solo più morbido", "Mantenere il contesto dando risalto al soggetto"],
        ["Selezione manuale in un editor", "Tracci tu il contorno", "Bordi complessi su un'immagine importante, avendo tempo"],
      ],
    },
    useCases: {
      title: "A cosa serve un PNG senza sfondo",
      items: [
        { title: "Schede prodotto", text: "Metti l'articolo su bianco o su un colore pieno per un negozio o un annuncio." },
        { title: "Foto profilo e curriculum", text: "Sostituisci uno sfondo confuso con il colore che preferisci nel tuo documento." },
        { title: "Presentazioni e documenti", text: "Inserisci il soggetto in una diapositiva senza rettangolo attorno." },
        { title: "Sticker e miniature", text: "Sovrapponi il ritaglio a un'altra immagine o a un titolo." },
      ],
    },
    limits: {
      title: "Dove lo strumento fatica",
      items: [
        "Capelli, pelo, vetro e fumo possono perdere dettagli fini o conservare un leggero alone.",
        "Un soggetto di colore simile allo sfondo è più difficile da separare.",
        "Su uno sfondo uniforme, una zona completamente racchiusa dal soggetto (per esempio tra braccio e corpo) può restare.",
        "Non c'è un pennello per correggere il risultato a mano.",
        "Le immagini oltre 25 MB o oltre 6.000 pixel sul lato lungo vengono rifiutate.",
      ],
    },
    next: { text: "Il ritaglio sembra un po' morbido?", path: "/sharpen-image", label: "Migliora la nitidezza della foto" },
    faqs: [
      {
        q: "Come faccio un PNG trasparente da un JPG?",
        a: "Carica il JPG, controlla l'anteprima sulla scacchiera e scarica: il risultato è un PNG con trasparenza. Se la tua immagine ha già lo sfondo trasparente, lo strumento lo mantiene e pulisce solo i bordi.",
      },
      {
        q: "Posso avere uno sfondo bianco invece che trasparente?",
        a: "Lo strumento consegna un PNG trasparente. Per il bianco, appoggialo su un livello o una diapositiva bianca in qualsiasi programma.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Per rendere più nitida una foto online, caricala, scegli Leggera, Standard o Forte e scarica il risultato. Lo strumento rafforza i contorni già presenti: non ricostruisce i dettagli persi con una sfocatura marcata. Una foto al giorno in dimensioni ridotte è gratuita, senza account.",
    compare: {
      title: "Nitidezza, ingrandimento o nuovo scatto?",
      head: ["Metodo", "Cosa fa", "Adatto a"],
      rows: [
        ["Nitidezza online (questo strumento)", "Aumenta il contrasto dei bordi in tre intensità, lasciando quasi intatte le zone uniformi", "Una correzione rapida senza installare programmi"],
        ["Maschera di contrasto in un editor", "Regoli tu fattore, raggio e soglia", "Controllo fine su un'immagine importante"],
        ["Ingrandimento (upscaling)", "Aggiunge pixel per un'immagine più grande", "Stampe grandi; questo strumento non ingrandisce"],
        ["Rifare la foto", "Cattura dettagli veri", "Foto molto mossa o fuori fuoco"],
      ],
    },
    useCases: {
      title: "Quando aumentare la nitidezza aiuta",
      items: [
        { title: "Foto ridimensionate", text: "Riducendo un'immagine i bordi spesso si ammorbidiscono; la nitidezza li ridisegna." },
        { title: "Foto ricevute in chat", text: "Un'immagine compressa appare meno piatta con l'intensità Leggera." },
        { title: "Documenti e schermate", text: "I bordi delle lettere guadagnano contrasto." },
        { title: "Foto di prodotti", text: "Materiali e spigoli risaltano di più in un annuncio." },
      ],
    },
    limits: {
      title: "Cosa la nitidezza non può fare",
      items: [
        "Correggere il mosso o la messa a fuoco sbagliata: una foto molto sfocata è oltre le possibilità dello strumento.",
        "Aumentare la risoluzione: le dimensioni restano le stesse.",
        "Evitare ogni effetto collaterale: su foto rumorose o molto compresse i difetti possono notarsi di più, soprattutto con Forte.",
        "Il risultato è un PNG, a volte più pesante del JPG originale.",
        "Limiti di caricamento: 25 MB e 6.000 pixel sul lato lungo.",
      ],
    },
    next: { text: "Vuoi poi isolare il soggetto?", path: "/remove-background", label: "Rimuovi lo sfondo dalla foto" },
    faqs: [
      {
        q: "Come si sistema una foto sfocata?",
        a: "Se è solo un po' morbida, Standard o Forte restituiscono definizione ai contorni. Se il soggetto è illeggibile per il movimento o la messa a fuoco, nessuna nitidezza lo recupera: conviene rifare la foto o cercare il file originale.",
      },
      {
        q: "Si può rendere leggibile un testo sfocato?",
        a: "Un testo leggermente morbido guadagna contrasto e si legge meglio. Le lettere ormai indistinguibili non vengono ricostruite.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Per estrarre una foto da un video, apri qui il file, vai al momento che ti interessa e salvalo come PNG. È il tuo browser a leggere il video, che non viene mai caricato. Un download al giorno in dimensioni ridotte è gratuito; la piena risoluzione è quella del video.",
    compare: {
      title: "Estrarre un fotogramma o fare uno screenshot?",
      head: ["Metodo", "Risoluzione ottenuta", "Attenzione a"],
      rows: [
        ["Estrazione del fotogramma (questo strumento)", "Quella del video", "Il browser deve poter riprodurre il formato"],
        ["Screenshot", "Quella dell'area mostrata sullo schermo", "Possono entrare i comandi del lettore e il ridimensionamento"],
        ["Esportazione da un editor video", "Quella del progetto", "Serve installarlo e creare un progetto"],
      ],
    },
    useCases: {
      title: "Perché salvare un fotogramma",
      items: [
        { title: "Miniature e copertine", text: "Scegli l'istante più efficace del tuo video." },
        { title: "Foto dai tuoi filmati", text: "Conserva un ricordo o un prodotto ripreso ma mai fotografato." },
        { title: "Documentazione", text: "Blocca il passaggio esatto di una dimostrazione o di un errore." },
        { title: "Riferimenti visivi", text: "Salva un'inquadratura da ripetere alla prossima ripresa." },
      ],
    },
    limits: {
      title: "Limiti da conoscere",
      items: [
        "Funzionano solo i formati che il browser sa decodificare, di solito MP4 e WebM. Alcuni file MOV, MKV o HEVC non si aprono.",
        "Il video può pesare al massimo 500 MB.",
        "Il fotogramma non è più nitido del video: il mosso di quell'istante rimane.",
        "I fotogrammi si salvano uno alla volta; non c'è l'esportazione automatica di tutti.",
      ],
    },
    next: { text: "Il fotogramma è un po' morbido?", path: "/sharpen-image", label: "Aumenta la nitidezza del fotogramma" },
    faqs: [
      {
        q: "Perché il fotogramma estratto è sfocato?",
        a: "Nei video l'azione veloce produce spesso mosso. Scegli un momento più fermo, qualche fotogramma prima o dopo, poi aumenta leggermente la nitidezza se serve.",
      },
      {
        q: "Posso estrarre una foto da un video senza programmi?",
        a: "Sì. Lo strumento funziona interamente nel browser, da computer o telefono, senza installare nulla.",
      },
    ],
  },
};

export default it;
