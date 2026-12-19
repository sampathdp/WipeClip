import type { ToolContentSet } from "./types";

const pl: ToolContentSet = {
  removeBackground: {
    answer:
      "Aby usunąć tło ze zdjęcia, prześlij plik JPG, PNG lub WebP (do 25 MB): WipeClip rozpozna obiekt i odda przezroczysty PNG, bez ręcznego wycinania. Jedno wycięcie dziennie w zmniejszonym rozmiarze jest darmowe i nie wymaga konta.",
    compare: {
      title: "Usunąć tło, przyciąć czy rozmyć?",
      head: ["Metoda", "Co dzieje się z tłem", "Kiedy użyć"],
      rows: [
        ["Usuwanie tła (to narzędzie)", "Znika: dostajesz przezroczysty PNG", "Zdjęcia produktów, zdjęcia profilowe, slajdy, naklejki"],
        ["Przycinanie", "Znika tylko to, co poza prostokątem; tło wokół obiektu zostaje", "Obiekt już wypełnia kadr, a tło nie przeszkadza"],
        ["Rozmycie tła", "Zostaje, tylko zmiękczone", "Chcesz zachować kontekst i wyróżnić obiekt"],
        ["Ręczne zaznaczanie w edytorze", "Sam obrysowujesz krawędź", "Trudne krawędzie na jednym ważnym zdjęciu, gdy masz czas"],
      ],
    },
    useCases: {
      title: "Do czego przydaje się PNG bez tła",
      items: [
        { title: "Karty produktów", text: "Ustaw przedmiot na bieli lub jednolitym kolorze do sklepu albo ogłoszenia." },
        { title: "Zdjęcia profilowe i do CV", text: "Zastąp zagracone tło dowolnym kolorem w swoim dokumencie." },
        { title: "Prezentacje i dokumenty", text: "Wstaw obiekt na slajd bez prostokąta wokół niego." },
        { title: "Naklejki i miniatury", text: "Nałóż wycięty obiekt na inne zdjęcie lub nagłówek." },
      ],
    },
    limits: {
      title: "Z czym narzędzie radzi sobie gorzej",
      items: [
        "Włosy, futro, szkło i dym mogą stracić drobne szczegóły albo zachować delikatną obwódkę.",
        "Obiekt w kolorze zbliżonym do tła trudniej oddzielić.",
        "Na jednolitym tle fragment całkowicie otoczony przez obiekt (np. między ręką a tułowiem) może pozostać.",
        "Nie ma pędzla do ręcznego poprawiania wyniku.",
        "Obrazy większe niż 25 MB lub dłuższe niż 6000 pikseli na dłuższym boku są odrzucane.",
      ],
    },
    next: { text: "Wycięty obiekt wygląda trochę miękko?", path: "/sharpen-image", label: "Wyostrz zdjęcie" },
    faqs: [
      {
        q: "Jak zrobić przezroczysty PNG z pliku JPG?",
        a: "Prześlij JPG, sprawdź podgląd na szachownicy i pobierz: wynikiem jest PNG z przezroczystością. Jeśli obraz ma już przezroczyste tło, narzędzie je zachowa i tylko oczyści krawędzie.",
      },
      {
        q: "Czy można dostać białe tło zamiast przezroczystego?",
        a: "Narzędzie zwraca przezroczysty PNG. Aby uzyskać biel, połóż go na białej warstwie lub slajdzie w dowolnym programie.",
      },
    ],
  },
  sharpenImage: {
    answer:
      "Aby wyostrzyć zdjęcie online, prześlij je, wybierz siłę Lekka, Standardowa lub Mocna i pobierz wynik. Narzędzie wzmacnia krawędzie, które już są na zdjęciu; nie odtworzy szczegółów utraconych przez silne rozmycie. Jedno zdjęcie dziennie w zmniejszonym rozmiarze jest darmowe, bez konta.",
    compare: {
      title: "Wyostrzyć, powiększyć czy zrobić nowe zdjęcie?",
      head: ["Metoda", "Co robi", "Dla kogo"],
      rows: [
        ["Wyostrzanie online (to narzędzie)", "Podnosi kontrast krawędzi w trzech stopniach, prawie nie ruszając gładkich obszarów", "Szybka poprawka bez instalowania programów"],
        ["Maska wyostrzająca w edytorze", "Sam ustawiasz siłę, promień i próg", "Precyzyjna kontrola nad ważnym zdjęciem"],
        ["Powiększanie (upscaling)", "Dodaje piksele, obraz staje się większy", "Duże wydruki; to narzędzie nie powiększa"],
        ["Nowe zdjęcie", "Rejestruje prawdziwe szczegóły", "Zdjęcie mocno poruszone lub nieostre"],
      ],
    },
    useCases: {
      title: "Kiedy wyostrzanie pomaga",
      items: [
        { title: "Zmniejszone zdjęcia", text: "Po zmniejszeniu krawędzie często miękną; wyostrzanie je przywraca." },
        { title: "Zdjęcia z komunikatorów", text: "Skompresowany obraz wygląda mniej płasko przy sile Lekkiej." },
        { title: "Dokumenty i zrzuty ekranu", text: "Krawędzie liter zyskują kontrast." },
        { title: "Zdjęcia produktów", text: "Faktura i kontury są lepiej widoczne w ogłoszeniu." },
      ],
    },
    limits: {
      title: "Czego wyostrzanie nie potrafi",
      items: [
        "Naprawić poruszenia ani złej ostrości: mocno rozmazane zdjęcie jest poza zasięgiem tego narzędzia.",
        "Zwiększyć rozdzielczości: wymiary pozostają bez zmian.",
        "Uniknąć wszystkich skutków ubocznych: przy szumie lub silnej kompresji wady mogą być bardziej widoczne, zwłaszcza przy sile Mocnej.",
        "Wynik to PNG, czasem cięższy niż oryginalny JPG.",
        "Limity przesyłania: 25 MB i 6000 pikseli na dłuższym boku.",
      ],
    },
    next: { text: "Chcesz potem wyciąć obiekt?", path: "/remove-background", label: "Usuń tło ze zdjęcia" },
    faqs: [
      {
        q: "Jak poprawić nieostre zdjęcie?",
        a: "Jeśli jest tylko lekko miękkie, siła Standardowa lub Mocna przywróci wyrazistość krawędzi. Jeśli obiektu nie da się rozpoznać przez ruch lub złą ostrość, żadne wyostrzanie nie pomoże: zrób nowe zdjęcie albo znajdź oryginalny plik.",
      },
      {
        q: "Czy rozmazany tekst stanie się czytelny?",
        a: "Lekko miękki tekst zyska kontrast i będzie czytał się wygodniej. Liter, których nie da się już odróżnić, narzędzie nie odtworzy.",
      },
    ],
  },
  extractVideoFrame: {
    answer:
      "Aby zapisać klatkę z filmu, otwórz tutaj plik, przejdź do wybranego momentu i zapisz go jako PNG. Film czyta Twoja przeglądarka i nigdy nie jest wysyłany. Jedno pobranie dziennie w zmniejszonym rozmiarze jest darmowe; pełna rozdzielczość odpowiada rozdzielczości filmu.",
    compare: {
      title: "Wyciąć klatkę czy zrobić zrzut ekranu?",
      head: ["Metoda", "Uzyskana rozdzielczość", "Na co uważać"],
      rows: [
        ["Zapis klatki (to narzędzie)", "Taka jak w filmie", "Przeglądarka musi odtwarzać dany format"],
        ["Zrzut ekranu", "Taka jak obszar widoczny na ekranie", "Do obrazu mogą trafić przyciski odtwarzacza i skalowanie"],
        ["Eksport z edytora wideo", "Taka jak w projekcie", "Trzeba go zainstalować i utworzyć projekt"],
      ],
    },
    useCases: {
      title: "Po co zapisywać klatkę z filmu",
      items: [
        { title: "Miniatury i okładki", text: "Wybierz najbardziej wymowny moment nagrania." },
        { title: "Zdjęcia z własnych filmów", text: "Zachowaj wspomnienie lub sfilmowany produkt, którego nie sfotografowałeś." },
        { title: "Dokumentacja", text: "Zatrzymaj dokładny krok pokazu lub błędu." },
        { title: "Inspiracje", text: "Zapisz kadr, który chcesz powtórzyć przy kolejnym nagraniu." },
      ],
    },
    limits: {
      title: "Warto wiedzieć",
      items: [
        "Działają tylko formaty, które przeglądarka potrafi odkodować, zwykle MP4 i WebM. Niektóre pliki MOV, MKV lub HEVC się nie otworzą.",
        "Film może mieć maksymalnie 500 MB.",
        "Klatka nie jest ostrzejsza niż film: rozmycie ruchu z tej chwili zostaje.",
        "Klatki zapisuje się pojedynczo; nie ma automatycznego eksportu wszystkich.",
      ],
    },
    next: { text: "Klatka jest trochę miękka?", path: "/sharpen-image", label: "Wyostrz zapisaną klatkę" },
    faqs: [
      {
        q: "Dlaczego zapisana klatka jest rozmazana?",
        a: "Przy szybkim ruchu filmy często mają rozmycie. Wybierz spokojniejszy moment kilka klatek wcześniej lub później i w razie potrzeby lekko wyostrz.",
      },
      {
        q: "Czy można zapisać zdjęcie z filmu bez programu?",
        a: "Tak. Narzędzie działa w całości w przeglądarce, na komputerze i telefonie, bez instalowania czegokolwiek.",
      },
    ],
  },
};

export default pl;
