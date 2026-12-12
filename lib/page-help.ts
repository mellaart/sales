// Paginahandleidingen: pas hier de tekst per pagina aan. Geen HTML nodig.
// Houd knopnamen gelijk aan de applicatie en beschrijf ook het resultaat van de actie.
export type HelpSection = {
  title: string;
  steps: { title: string; text: string }[];
  check: string;
  tip?: string;
};
export type PageHelp = { path: string; title: string; intro: string; sections: HelpSection[] };

export const PAGE_HELP: PageHelp[] = [
  {
    "path": "/",
    "title": "Dashboard",
    "intro": "Gebruik het dashboard als startpunt voor offertes, klantacties en de planning van implementaties.",
    "sections": [
      {
        "title": "Dashboard",
        "steps": [
          {
            "title": "Werk het overzicht bij",
            "text": "Klik op Vernieuwen. Bekijk de aantallen deals, maandwaarde, gemiddelde en laatste deal."
          },
          {
            "title": "Start de juiste offerte",
            "text": "Kies Nieuwe klant voor de Calculator. Kies Nieuwe offerte voor een uitbreiding via Assets. Offertes beheren opent Deals."
          },
          {
            "title": "Verwerk klantacties",
            "text": "Open Nieuwe klantacties. Bekijk ontvangen formulieren, online akkoorden, opmerkingen en aangeleverde bestanden."
          },
          {
            "title": "Controleer de planning",
            "text": "Open Planning en voortgang. Klik op een teller, bijvoorbeeld Livegang verstreken, om de bijbehorende implementaties te bekijken."
          },
          {
            "title": "Pak aandachtspunten op",
            "text": "Open een dossier onder Facturatie nodig of Aandacht nodig. Bekijk onder Laatste deals een recente offerte via Open."
          }
        ],
        "check": "Je hebt een concrete deal, klantactie of implementatie geopend om verder te behandelen.",
        "tip": "De getoonde gegevens hangen af van je rol en toegang. Een leeg blok kan betekenen dat er momenteel geen acties zijn."
      }
    ]
  },
  {
    "path": "/calculator",
    "title": "Calculator",
    "intro": "Maak een prijsvoorstel voor een nieuwe klant of een extra bedrijf van een bestaande klant.",
    "sections": [
      {
        "title": "Calculator: klant en keuzes",
        "steps": [
          {
            "title": "Kies het type klant",
            "text": "Selecteer bij Type klant Nieuwe klant of Bestaande klant - extra bedrijf. Vul de klantnaam, postcode en contactpersoon in."
          },
          {
            "title": "Maak het voorstel herkenbaar",
            "text": "Controleer Titel voorstel en Sales consultant. Gebruik een titel waarmee je de offerte later in Deals terugvindt."
          },
          {
            "title": "Vul de gebruikers in",
            "text": "Stel extra gebruikers, chauffeursgebruikers en planningsapp-gebruikers in. Heeft de klant in totaal 5 gebruikers nodig? Vul bij Aantal extra gebruikers 4 in. De hoofdgebruiker telt al mee. Heeft de klant alleen de hoofdgebruiker nodig? Vul bij Aantal extra gebruikers 0 in."
          },
          {
            "title": "Selecteer de onderdelen",
            "text": "Kies modules, support, klantportaal en Smart Connect. De calculator kiest op basis van de invoer automatisch een passend pakket."
          },
          {
            "title": "Controleer de samenvatting",
            "text": "Bekijk het totaal aantal gebruikers, het pakket en de maandprijs. Loop bij afwijkingen je aantallen en ingeschakelde opties na."
          }
        ],
        "check": "De klantgegevens en de gewenste samenstelling staan goed. Ga hieronder verder met implementatiekosten en opslaan.",
        "tip": "Voor een uitbreiding bij een bestaande administratie start je meestal bij Sales > Assets; daar zie je wat de klant al heeft."
      },
      {
        "title": "Calculator: controleren en bewaren",
        "steps": [
          {
            "title": "Controleer implementatie",
            "text": "Bekijk de berekende implementatie en vul, indien afgesproken, Correctie implementatie in."
          },
          {
            "title": "Controleer reiskosten",
            "text": "Controleer Prijs implementatie inclusief reiskosten en Postcode eerste 2 cijfers. Bekijk regio, prijs per dag en het berekende totaal."
          },
          {
            "title": "Voeg extra werk toe",
            "text": "Gebruik Ontwikkeling toevoegen voor afgesproken maatwerk. Vul waar nodig extra administraties in en controleer de kosten."
          },
          {
            "title": "Lees het resultaat",
            "text": "Controleer licentie, support, uitbreidingen, maandprijs en implementatie totaal. Vul Opmerkingen voor voorstel in voor de klant."
          },
          {
            "title": "Bewaar en controleer",
            "text": "Klik op Opslaan in Deals. Open de opgeslagen deal en controleer klantnaam en bedragen. Met Exporteer PDF download je het voorstel."
          }
        ],
        "check": "De offerte staat in Deals. Een PDF-download op zichzelf is geen bevestiging dat je de deal hebt opgeslagen.",
        "tip": "Controleer de PDF voordat je deze deelt: klant, aantallen, pakket, toelichting en bedragen."
      }
    ]
  },
  {
    "path": "/deals",
    "title": "Deals",
    "intro": "Deals bevat opgeslagen calculatorvoorstellen, uitbreidingen en overige offertes.",
    "sections": [
      {
        "title": "Deals: zoeken en aanpassen",
        "steps": [
          {
            "title": "Kies de juiste lijst",
            "text": "Open Actieve deals. Staat de offerte daar niet? Kijk bij Gearchiveerde deals."
          },
          {
            "title": "Beperk de resultaten",
            "text": "Kies Alles, Uitbreidingen, Diversen of Calculator. Gebruik het zoekveld om de juiste klant of offerte te vinden."
          },
          {
            "title": "Open de deal",
            "text": "Klik bij de juiste kaart op Open. Controleer de klant en het offertetype voordat je iets wijzigt."
          },
          {
            "title": "Werk de offerte bij",
            "text": "Pas de beschikbare invoervelden, regels en toelichting aan. Klik op Opslaan en herberekenen en lees de melding."
          },
          {
            "title": "Controleer de uitkomst",
            "text": "Vergelijk de nieuwe bedragen met de afspraken. Gebruik Exporteer PDF om de bijgewerkte offerte te controleren."
          }
        ],
        "check": "De juiste deal is bijgewerkt en de herberekende bedragen zijn gecontroleerd.",
        "tip": "Een wijziging kan een eerder aangemaakte akkoordlink ongeldig maken. Controleer daarom ook het blok Akkoord klant."
      }
    ]
  },
  {
    "path": "/deals/",
    "title": "Deals",
    "intro": "Gebruik het detaildossier om de offerte te versturen, het akkoord te volgen en het vervolg te starten.",
    "sections": [
      {
        "title": "Deals: versturen en opvolgen",
        "steps": [
          {
            "title": "Controleer layout en ontvanger",
            "text": "Scroll naar Offerte layout. Kies de passende layout en controleer E-mailadres klant en de offertegegevens."
          },
          {
            "title": "Verstuur de offerte",
            "text": "Klik op Direct verzenden via Outlook wanneer de offerte klaar is. Verbind Outlook als daarom wordt gevraagd. De mail krijgt automatisch een akkoordlink."
          },
          {
            "title": "Volg het klantakkoord",
            "text": "Bekijk Akkoord klant en klik zo nodig op Status vernieuwen. Bij een verlopen link of gewijzigde offerte verstuur je een nieuwe versie."
          },
          {
            "title": "Leg een ander akkoord vast",
            "text": "Gebruik Telefonisch akkoord vastleggen alleen wanneer dat akkoord werkelijk is ontvangen. Zonder akkoord doorzetten slaat de akkoordstap bewust over."
          },
          {
            "title": "Start het vervolg",
            "text": "Gebruik bij een nieuwe klant Nieuwe klant - start implementatie. Werk daarna het klantformulier en de benodigde implementatiegegevens af."
          },
          {
            "title": "Rond het dossier af",
            "text": "Gebruik Klaar en archiveren wanneer het dossier is afgehandeld. Je vindt het later terug onder Gearchiveerde deals."
          }
        ],
        "check": "Verzending en akkoordstatus zijn gecontroleerd; de implementatie of verdere afhandeling kan worden opgepakt.",
        "tip": "Direct verzenden via Outlook verstuurt de mail. Controleer dus vóór de klik de ontvanger, inhoud en bijlagen."
      }
    ]
  },
  {
    "path": "/assets",
    "title": "Assets",
    "intro": "Bekijk de huidige assets van een debiteur voordat je een uitbreiding adviseert.",
    "sections": [
      {
        "title": "Assets: bestaande klant opzoeken",
        "steps": [
          {
            "title": "Zoek de debiteur",
            "text": "Vul een bedrijfsnaam, contactnaam, e-mailadres of relatienummer in en klik op Zoeken."
          },
          {
            "title": "Selecteer de juiste relatie",
            "text": "Controleer het zoekresultaat en kies de bedoelde debiteur. Wacht tot de assets zijn geladen."
          },
          {
            "title": "Kies eventueel een peildatum",
            "text": "Laat Assets vanaf datum leeg voor de huidige assets. Kies een datum om assets te zien die dan aanwezig zijn of later starten."
          },
          {
            "title": "Bekijk de assetgroepen",
            "text": "Controleer pakket, gebruikers, support en aanwezige modules. De pagina toont totalen per assetclass."
          },
          {
            "title": "Bepaal wat erbij moet",
            "text": "Vergelijk de bestaande situatie met de klantwens. Open de benodigde uitbreidingsonderdelen lager op de pagina."
          }
        ],
        "check": "Je weet welke onderdelen de klant al heeft en welke uitbreiding je gaat aanbieden.",
        "tip": "Bij meerdere Smart Trade-pakketten toont de pagina de pakketgroep met het hoogste asset-ID. Controleer de administratie en de getoonde selectie."
      },
      {
        "title": "Assets: uitbreiding naar Deals",
        "steps": [
          {
            "title": "Kies gebruikers en modules",
            "text": "Open Extra gebruikers en Modules. Vul de extra aantallen in; selecteer bij modules de gewenste eindstand."
          },
          {
            "title": "Voeg overige opties toe",
            "text": "Gebruik Klantenportaal, Smart Connect, Servicekosten en Extra administratie waar nodig. Controleer aantallen: verschillende offerte-aantallen starten op 0."
          },
          {
            "title": "Beoordeel bijzondere regels",
            "text": "Gebruik Inkijk administratie alleen bij de bedoelde omzetting. Voeg eenmalige kosten, zoals maatwerk, toe via Diversen."
          },
          {
            "title": "Controleer alle kosten",
            "text": "Bekijk Complete prijsvergelijking en Implementatie en reiskosten. Let op meldingen dat contractprijzen ontbreken of de vergelijking een schatting is."
          },
          {
            "title": "Schrijf de toelichting",
            "text": "Vul Toelichting offerte in. Controleer het aantal geselecteerde regels bij Uitbreidingen doorzetten."
          },
          {
            "title": "Maak de offerte aan",
            "text": "Klik op Maak deal van uitbreidingen. Open de deal, controleer de regels en vervolg de verzending vanuit Deals."
          }
        ],
        "check": "De uitbreiding staat als deal klaar met de juiste maandelijkse, jaarlijkse en eenmalige bedragen.",
        "tip": "Een bedrag per jaar is geen maandbedrag. Controleer de eenheden bij servicekosten afzonderlijk."
      }
    ]
  },
  {
    "path": "/implementatie",
    "title": "Implementatie",
    "intro": "Gebruik het overzicht om werk te verdelen en de planning te bewaken.",
    "sections": [
      {
        "title": "Implementatie: plannen en toewijzen",
        "steps": [
          {
            "title": "Vernieuw het overzicht",
            "text": "Klik op Vernieuwen. Bekijk de aantallen niet-toegewezen, actieve en afgeronde implementaties."
          },
          {
            "title": "Zoek het juiste dossier",
            "text": "Open Implementaties vinden en gebruik de beschikbare filters. Open eventueel Voortgang en prognose voor het totaalbeeld."
          },
          {
            "title": "Wijs een collega toe",
            "text": "Kies bij de implementatie Toewijzen aan gebruiker. Dit kan alleen met voldoende schrijfrechten."
          },
          {
            "title": "Werk status en notities bij",
            "text": "Kies de passende Status en leg afspraken vast in Interne notities. Verlaat het tekstveld en controleer de opslagmelding."
          },
          {
            "title": "Open het detaildossier",
            "text": "Klik op Open implementatie. Gebruik Open deal als je de oorspronkelijke offerte en commerciële afspraken nodig hebt."
          }
        ],
        "check": "De implementatie heeft een verantwoordelijke en een actuele status; de uitvoerder kan in het dossier verder.",
        "tip": "Ontbreekt een prognose? Controleer of het dagenbudget, de verdeling en de geboekte uren beschikbaar zijn."
      }
    ]
  },
  {
    "path": "/implementatie/",
    "title": "Implementatie",
    "intro": "Werk vanuit het dossier de inrichting, afspraken en voortgang bij.",
    "sections": [
      {
        "title": "Implementatie: uitvoeren en volgen",
        "steps": [
          {
            "title": "Vul de basisgegevens aan",
            "text": "Open Implementatiegegevens. Controleer administratie, start implementatie, geplande livegang, werkelijke livegang en financieel pakket."
          },
          {
            "title": "Controleer budget en werk",
            "text": "Open Urenbudget en voortgang en de beschikbare taken. Controleer de begrote tijd, verdeling en voortgang."
          },
          {
            "title": "Plan de afspraken",
            "text": "Open Afspraken. Leg datum, verantwoordelijke, werkzaamheden en toelichting vast via de beschikbare invoervelden en actieknop."
          },
          {
            "title": "Deel de voortgang",
            "text": "Open Voortgang delen. Controleer het mobiele nummer voor sms-verificatie en de klanttoegang voordat je de klantlink deelt."
          },
          {
            "title": "Werk het dossier bij",
            "text": "Gebruik Bestanden aanleveren voor klantbestanden. Werk taken, werkzaamheden en de checklist in Implementatie beheren bij zodra ze zijn uitgevoerd."
          },
          {
            "title": "Rond gecontroleerd af",
            "text": "Controleer DNS, resterende taken, facturatiestappen en livegang. Werk daarna de status bij en controleer de opslagmelding."
          }
        ],
        "check": "Planning, klantinformatie en voortgang geven de werkelijke stand van de implementatie weer.",
        "tip": "Een afgevinkt werkpunt legt voortgang vast. Controleer afzonderlijk of bijvoorbeeld de order, factuur of externe inrichting werkelijk is uitgevoerd."
      }
    ]
  },
  {
    "path": "/prijzen",
    "title": "Prijzen",
    "intro": "Raadpleeg en, met schrijfrechten, beheer de centrale prijslijst voor berekeningen en offertes.",
    "sections": [
      {
        "title": "Prijzen",
        "steps": [
          {
            "title": "Laad de actuele prijslijst",
            "text": "Klik op Vernieuwen. Controleer Laatst opgeslagen en of de pagina Lezen of Schrijven aangeeft."
          },
          {
            "title": "Controleer pakketprijzen",
            "text": "Bekijk licentie en support per pakket, eerste gebruiker en volgende gebruikers. Controleer dagtarief, uurtarief en aantallen bezoeken."
          },
          {
            "title": "Controleer moduleprijzen",
            "text": "Scroll naar Moduleprijzen en setup. Controleer vereisten, maandprijs, pakketwissel, reiskosten en setupkosten."
          },
          {
            "title": "Controleer uitbreidingen",
            "text": "Bekijk klantportaal, Smart Connect, overige prijzen en jaarlijkse servicekosten. Onderin staan de reiskosten per regio."
          },
          {
            "title": "Sla een prijswijziging op",
            "text": "Pas alleen afgesproken tarieven aan en klik op Opslaan. Controleer de bevestiging en Laatst opgeslagen."
          }
        ],
        "check": "De prijslijst is geraadpleegd of de bedoelde wijziging is opgeslagen.",
        "tip": "De centrale prijzen beïnvloeden berekeningen. Controleer na een wijziging een relevante berekening voordat je een nieuwe offerte verstuurt."
      }
    ]
  },
  {
    "path": "/worldline",
    "title": "Worldline",
    "intro": "Maak per relatie een dossier voor de aansluitovereenkomst en bijbehorende documenten.",
    "sections": [
      {
        "title": "Worldline: dossier voorbereiden",
        "steps": [
          {
            "title": "Open of zoek het dossier",
            "text": "Gebruik Openen bij een bestaand project. Zoek anders onder Relatie selecteren op naam, e-mail of relatie-ID."
          },
          {
            "title": "Kies de juiste relatie",
            "text": "Controleer de klant. Open een bestaand project of kies Nieuw project wanneer er een nieuw dossier nodig is."
          },
          {
            "title": "Vul de overeenkomst in",
            "text": "Werk de velden onder Aansluitovereenkomst voorbereiden van boven naar beneden af. Controleer bedrijfs-, winkel-, bank- en ondertekengegevens."
          },
          {
            "title": "Controleer MCC en tarieven",
            "text": "Kies de passende MCC-code en controleer betaalkaarten en tarieven. Zet Refund alleen aan wanneer dat van toepassing is."
          },
          {
            "title": "Bewaar en bekijk de documenten",
            "text": "Klik op Opslaan en daarna Download PDF. Gebruik waar nodig UBO of Refund en controleer de gedownloade documenten."
          }
        ],
        "check": "Het Worldline-project bevat de juiste gegevens en een gecontroleerde aansluitovereenkomst.",
        "tip": "Voor het opzoeken van MCC-codes en Act sectoren gebruik je Admin > Pin MCC."
      },
      {
        "title": "Worldline: documenten afronden",
        "steps": [
          {
            "title": "Verstuur de klantmail",
            "text": "Controleer de gegevens en documenten en kies Direct verzenden via Outlook. Controleer daarna de verzendmelding."
          },
          {
            "title": "Leg externe verzending vast",
            "text": "Heb je de stukken buiten deze functie verzonden? Gebruik dan Markeer verstuurd om dat in het dossier bij te houden."
          },
          {
            "title": "Voeg ontvangen documenten toe",
            "text": "Scroll naar Uploaden en controleren. Sleep elk bestand naar de juiste documentsoort of gebruik de bestandskeuze."
          },
          {
            "title": "Controleer per document",
            "text": "Bekijk de controle-uitkomst en open of download het bestand. Gebruik Akkoord of de afwijzingsactie pas na inhoudelijke controle."
          },
          {
            "title": "Werk de projectstatus bij",
            "text": "Controleer of de benodigde aansluitovereenkomst, KvK-, ID-, bank- en eventuele refund-documenten compleet zijn."
          },
          {
            "title": "Archiveer na afronding",
            "text": "Gebruik Klaar en archiveren. Een gearchiveerd project vind je terug bij Gearchiveerde projecten; daar kun je het terugzetten naar actief."
          }
        ],
        "check": "Het dossier bevat de juiste documenten en de projectstatus weerspiegelt de voortgang.",
        "tip": "Automatische documentherkenning is een hulpmiddel. Controleer zelf of het bestand bij de juiste klant hoort en leesbaar en volledig is."
      }
    ]
  },
  {
    "path": "/ccv",
    "title": "CCV",
    "intro": "Gebruik deze pagina om het actuele CCV-wachtwoord te raadplegen.",
    "sections": [
      {
        "title": "CCV",
        "steps": [
          {
            "title": "Open CCV",
            "text": "Ga via Pin naar CCV. De kaart toont een berekend wachtwoord met datum en tijd."
          },
          {
            "title": "Controleer de tijd",
            "text": "Bekijk de getoonde dag en het uur. Klik op Vernieuwen wanneer het scherm al een tijd openstaat."
          },
          {
            "title": "Kopieer de actuele code",
            "text": "Klik op Kopieer wachtwoord en gebruik de code voor de bedoelde CCV-handeling."
          },
          {
            "title": "Bereken opnieuw als dat nodig is",
            "text": "Wordt de code niet geaccepteerd? Controleer de tijd en klik opnieuw op Vernieuwen voordat je verder zoekt."
          }
        ],
        "check": "Je gebruikt de actuele code uit de applicatie, niet een code uit een oude schermafbeelding.",
        "tip": "Raadpleeg de actuele waarde in de applicatie. Klik op Vernieuwen wanneer de pagina al een tijd openstaat."
      }
    ]
  },
  {
    "path": "/worldline/offerte",
    "title": "Offerte",
    "intro": "Stel een Worldline-offerte samen met apparaten, setup, servicekosten en eventueel een pincontract.",
    "sections": [
      {
        "title": "Offerte",
        "steps": [
          {
            "title": "Selecteer de debiteur",
            "text": "Zoek op bedrijfsnaam, contactnaam, e-mail of relatienummer. Kies de juiste relatie."
          },
          {
            "title": "Vul de producten in",
            "text": "Controleer Aantal apparaten, product, apparaatprijs, setupkosten, omschrijving en jaarlijkse servicekosten."
          },
          {
            "title": "Kies het pincontract",
            "text": "Zet Met PIN-contract via Worldline aan als dit is afgesproken. Controleer de jaarlijkse compliancefee en transactietarieven."
          },
          {
            "title": "Controleer de prijsopbouw",
            "text": "Producten en setup zijn eenmalig; servicekosten zijn jaarlijks. Worldline factureert de contractfee en transactiekosten rechtstreeks."
          },
          {
            "title": "Voeg de toelichting toe",
            "text": "Schrijf Toelichting offerte. Controleer aantallen, bedragen en de regels onder Offerte voorbereiden."
          },
          {
            "title": "Sla op in Deals",
            "text": "Klik op Offerte als deal opslaan. Open de deal om de offerte te bekijken, de PDF te downloaden en de verzending te verzorgen."
          }
        ],
        "check": "De Worldline-offerte staat als gecontroleerde deal klaar.",
        "tip": "De voorgestelde prijzen zijn uitgangspunten. Controleer de actuele tarieven voor iedere offerte; Worldline-contractkosten vallen buiten de Troublefree-totalen."
      }
    ]
  },
  {
    "path": "/worldline/testen",
    "title": "Worldline testen",
    "intro": "Laat de klant de netwerkverbindingen controleren vanaf een Windows-computer op hetzelfde netwerk als de betaalterminal.",
    "sections": [
      {
        "title": "Worldline testen",
        "steps": [
          {
            "title": "Deel de klantpagina",
            "text": "Open de link klantpagina voor de Worldline-netwerktest. Deze pagina kan de klant zonder inloggen openen."
          },
          {
            "title": "Download de test",
            "text": "Laat de klant Download Windows-test kiezen op een Windows 10- of 11-computer op het terminalnetwerk."
          },
          {
            "title": "Pak het bestand uit",
            "text": "Pak het ZIP-bestand uit en houd beide bestanden uit de map bij elkaar."
          },
          {
            "title": "Voer de controle uit",
            "text": "Dubbelklik op Start-Worldline-Test.cmd en kies vervolgens Start test."
          },
          {
            "title": "Lees en bewaar de uitslag",
            "text": "Groen betekent dat een uitgaande verbinding vanaf die computer mogelijk is. Bij rood: sla het rapport op en laat de netwerkbeheerder de host en poort controleren."
          }
        ],
        "check": "Er is een testuitslag vanaf het klantnetwerk; eventuele blokkades zijn met het rapport doorgezet.",
        "tip": "De tool controleert DNS, uitgaande TCP-connectiviteit en reactietijd. Hij wijzigt de firewall niet en voert geen betaling uit."
      }
    ]
  },
  {
    "path": "/retourpinnen",
    "title": "Retourpinnen",
    "intro": "Bereid het acceptatieformulier voor en laat de klant de gegevens via de klantlink afronden.",
    "sections": [
      {
        "title": "Retourpinnen",
        "steps": [
          {
            "title": "Open het klantdossier",
            "text": "Klik bij het juiste dossier op Openen of zoek en selecteer de relatie. Maak zo nodig een Nieuw project."
          },
          {
            "title": "Controleer de gegevens",
            "text": "Vul klant- en ondertekengegevens in. Controleer dat de wijzigingen zijn opgeslagen; gebruik zo nodig Opslaan."
          },
          {
            "title": "Controleer sms-verificatie",
            "text": "Vul het mobiele nummer in wanneer dit verplicht is. Verlaat het veld en wacht op de opslagbevestiging."
          },
          {
            "title": "Maak het klantformulier",
            "text": "Klik op Klantformulier maken. Gebruik Open formulier om de klantpagina te bekijken en Kopieer link als je de link nodig hebt."
          },
          {
            "title": "Verstuur en volg op",
            "text": "Controleer de ontvanger en klik op Direct verzenden via Outlook. Gebruik Status vernieuwen om het klantakkoord te volgen."
          },
          {
            "title": "Controleer het resultaat",
            "text": "Bekijk of het formulier Goedgekeurd is. Gebruik Nieuwe versie wanneer een nieuwe formulierreeks nodig is en controleer welke link je deelt."
          }
        ],
        "check": "Het formulier is verzonden of goedgekeurd en de dossierstatus is gecontroleerd.",
        "tip": "De klant vult het formulier zelf in en bevestigt de acceptatie. Een gemaakte klantlink is nog geen klantakkoord."
      }
    ]
  },
  {
    "path": "/gebruikers",
    "title": "Gebruikers",
    "intro": "Beheerders kunnen collega’s toevoegen en de toegang per gebruiker en rol beheren.",
    "sections": [
      {
        "title": "Gebruikers: collega toevoegen",
        "steps": [
          {
            "title": "Open gebruikersbeheer",
            "text": "Ga naar Admin > Gebruikers en klik zo nodig op Vernieuwen."
          },
          {
            "title": "Vul de nieuwe collega in",
            "text": "Ga naar Collega toegang geven. Vul E-mailadres en Naam in en kies de afgesproken Rol."
          },
          {
            "title": "Controleer de rol",
            "text": "Bekijk in Wat mag je per rol? welke tabbladen de rol kan lezen of wijzigen. Kies de rol die past bij de werkzaamheden."
          },
          {
            "title": "Maak de gebruiker aan",
            "text": "Klik op Gebruiker aanmaken. Lees de resultaatmelding: die vertelt of een activatiemail is verstuurd of een tijdelijk wachtwoord beschikbaar is."
          },
          {
            "title": "Controleer het account",
            "text": "Zoek de collega in het gebruikersoverzicht. Controleer naam, e-mailadres en rol. Deel een eventueel tijdelijk wachtwoord via het afgesproken veilige kanaal."
          }
        ],
        "check": "De collega staat met de bedoelde rol in het overzicht en weet hoe die kan inloggen.",
        "tip": "Een bestaand e-mailadres kan een bestaand profiel bijwerken. Controleer vooraf of de gebruiker al in de lijst staat."
      },
      {
        "title": "Gebruikers: rechten en herstel",
        "steps": [
          {
            "title": "Werk profielgegevens bij",
            "text": "Zoek de juiste gebruiker, pas de bedoelde velden aan en klik op Profiel opslaan."
          },
          {
            "title": "Pas de gebruikersrol aan",
            "text": "Kies bij de gebruiker de passende rol en controleer de bevestiging. Sommige beschermde accounts kunnen niet worden aangepast."
          },
          {
            "title": "Beheer rechten per rol",
            "text": "Kies in Wat mag je per rol? per tabblad Geen, Lezen of Schrijven. Controleer de melding na de wijziging; dit geldt voor de hele rol."
          },
          {
            "title": "Help bij inlogproblemen",
            "text": "Gebruik de beschikbare wachtwoord- of 2FA-resetactie alleen voor de gecontroleerde gebruiker. Volg de bevestiging en geef de vervolgstappen door."
          },
          {
            "title": "Beheer herstelcodes waar beschikbaar",
            "text": "Vul bij 2FA-herstelcodes de huidige 2FA-code in en kies Nieuwe codes maken. Bewaar de codes veilig; nieuwe codes maken de oude ongeldig."
          }
        ],
        "check": "De bedoelde gebruiker of rol is bijgewerkt en de betrokken collega kent de vervolgstap.",
        "tip": "Verwijderen is geen manier om tijdelijk de rol aan te passen. Controleer bij beheeracties steeds de naam en het e-mailadres."
      }
    ]
  },
  {
    "path": "/postcode",
    "title": "Postcode",
    "intro": "Zoek de reiskostenregio op aan de hand van de eerste twee cijfers van de postcode.",
    "sections": [
      {
        "title": "Postcode",
        "steps": [
          {
            "title": "Laad het overzicht",
            "text": "Open Postcode en klik zo nodig op Vernieuwen."
          },
          {
            "title": "Filter de tabel",
            "text": "Typ de eerste twee cijfers in Filter op postcode. Je kunt ook filteren op omschrijving, regio, kilometers of prijs."
          },
          {
            "title": "Controleer de juiste regel",
            "text": "Lees de omschrijving, regio, kilometers en prijs. Let bij meerdere regels met dezelfde postcode op het gebied, bijvoorbeeld een eiland."
          },
          {
            "title": "Pas gegevens aan indien nodig",
            "text": "Met schrijfrechten kun je de postcode-indeling, omschrijving, regio en kilometers aanpassen. Controleer de bijbehorende regioprijs."
          },
          {
            "title": "Sla op en controleer",
            "text": "Klik op Opslaan. Controleer de bevestiging en de toepassing in de relevante offerteberekening."
          }
        ],
        "check": "De juiste reiskostenregio is gevonden of de aangepaste postcode-indeling is opgeslagen.",
        "tip": "De tarieven van de regio’s beheer je bij Sales > Prijzen. Postcode koppelt het gebied aan de regio en kilometers."
      }
    ]
  },
  {
    "path": "/testen",
    "title": "Testen",
    "intro": "Gebruik de aparte testadministratie om relaties, orders en assets te controleren.",
    "sections": [
      {
        "title": "Testen",
        "steps": [
          {
            "title": "Open het testoverzicht",
            "text": "Ga naar Admin > Testen. Controleer de aanduiding Testadministratie."
          },
          {
            "title": "Kies het testonderdeel",
            "text": "Open Relaties testen, Orders testen of Assets testen, passend bij wat je wilt controleren."
          },
          {
            "title": "Zoek of laad testgegevens",
            "text": "Gebruik de zoek- en laadmogelijkheden van de gekozen pagina. Kies het juiste testrecord."
          },
          {
            "title": "Bekijk het resultaat",
            "text": "Controleer de relatiegegevens, orderdetails of assetgegevens en bijbehorende assetklassen."
          },
          {
            "title": "Leg een afwijking vast",
            "text": "Noteer het onderdeel, de gebruikte testgegevens en de foutmelding of afwijkende waarde zodat deze kan worden onderzocht."
          }
        ],
        "check": "De koppeling of testgegevens zijn gecontroleerd en een eventuele afwijking is concreet beschreven.",
        "tip": "Het startscherm vermeldt Alleen lezen. Eventuele aanmaakfuncties in onderliggende testschermen gebruik je uitsluitend voor een bewuste test in de testadministratie."
      }
    ]
  },
  {
    "path": "/worldline-mcc",
    "title": "Pin MCC",
    "intro": "Zoek de juiste MCC-code, omschrijving en Act sector voor een Worldline-aansluitovereenkomst.",
    "sections": [
      {
        "title": "Pin MCC",
        "steps": [
          {
            "title": "Open het naslagoverzicht",
            "text": "Kies Admin > Pin MCC. De paginatitel is Worldline MCC."
          },
          {
            "title": "Zoek de activiteit",
            "text": "Typ een code in Filter op MCC of een activiteit in Filter op omschrijving."
          },
          {
            "title": "Verfijn eventueel op sector",
            "text": "Gebruik Filter op Act sector om de resultaten verder te beperken."
          },
          {
            "title": "Controleer de omschrijving",
            "text": "Lees de volledige activiteit en vergelijk die met de bedrijfsactiviteiten van de klant."
          },
          {
            "title": "Gebruik de juiste code",
            "text": "Neem de gecontroleerde MCC-code en bijbehorende sector mee naar het Worldline-dossier."
          }
        ],
        "check": "Je hebt een passende code met bijbehorende omschrijving en Act sector gevonden.",
        "tip": "Dit is een leesoverzicht. Een filter wijzigen past de MCC-lijst niet aan."
      }
    ]
  },
  {
    "path": "/werkzaamheden",
    "title": "Werkzaamheden",
    "intro": "Beheer standaardomschrijvingen en begrote uren voor offertes en implementaties.",
    "sections": [
      {
        "title": "Werkzaamheden",
        "steps": [
          {
            "title": "Open de juiste groep",
            "text": "Kies Taken of Modules en koppelingen. Gebruik Alles openen of Alles sluiten om het overzicht te bedienen."
          },
          {
            "title": "Schrijf de klantomschrijving",
            "text": "Controleer per onderdeel wat de klant leest. Gebruik duidelijke, concrete omschrijvingen."
          },
          {
            "title": "Vul werkzaamheden in",
            "text": "Voer de werkzaamheden per regel in. Iedere niet-lege regel wordt afzonderlijk verwerkt."
          },
          {
            "title": "Begroot de tijd",
            "text": "Vul standaard begrote uren in. Gebruik 0 voor werk zonder consultancytijd en een eenheid, zoals prijslijst, voor herhaalwerk."
          },
          {
            "title": "Sla de wijzigingen op",
            "text": "Klik op Opslaan en controleer de bevestiging. Bekijk in een relevante implementatie of de omschrijving en begroting aansluiten."
          }
        ],
        "check": "De standaardteksten en begrote uren zijn opgeslagen voor gebruik in offertes en implementaties.",
        "tip": "De pagina toont hoeveel uur een implementatiedag bevat. Dat uitgangspunt beheer je bij Admin > Instellingen."
      }
    ]
  },
  {
    "path": "/mailchimp",
    "title": "Mailchimp",
    "intro": "Controleer eerst welke contacten en tags naar Mailchimp gaan en voer daarna de synchronisatie uit.",
    "sections": [
      {
        "title": "Mailchimp",
        "steps": [
          {
            "title": "Controleer de koppeling",
            "text": "Bekijk de verbindingsmeldingen en het gekozen Mailchimp-publiek. Selecteer het bedoelde publiek als dat nodig is."
          },
          {
            "title": "Vernieuw het voorbeeld",
            "text": "Klik op Voorbeeld vernieuwen. Wacht tot de vergelijking klaar is voordat je aantallen beoordeelt."
          },
          {
            "title": "Beoordeel contacten en tags",
            "text": "Gebruik zoeken en de status- en tagfilters. Controleer Nieuw, Bijwerken, Niet herinschrijven en eventuele conflicten."
          },
          {
            "title": "Synchroniseer het gecontroleerde vooroverzicht",
            "text": "Klik op Synchroniseren met Mailchimp als het vooroverzicht klopt. Wacht op de resultaatmelding."
          },
          {
            "title": "Los fouten gericht op",
            "text": "Bekijk Mislukte synchronisaties. Herstel de genoemde oorzaak en gebruik Opnieuw proberen; controleer daarna de status en laatste synchronisatie."
          }
        ],
        "check": "Het resultaat van de synchronisatie is gecontroleerd en resterende fouten hebben een duidelijke vervolgstap.",
        "tip": "Niet herinschrijven betekent dat je het contact niet opnieuw moet inschrijven via deze synchronisatie. Volg de concrete melding; herhaald proberen lost een ongeldig adres of verwijdering niet op."
      }
    ]
  },
  {
    "path": "/admin/log",
    "title": "Log",
    "intro": "Zoek terug wie een handeling heeft uitgevoerd en welke gegevens zijn gewijzigd.",
    "sections": [
      {
        "title": "Log",
        "steps": [
          {
            "title": "Kies een zoekterm",
            "text": "Vul onder Zoeken een gebruiker, klant of record in."
          },
          {
            "title": "Beperk de zoekopdracht",
            "text": "Kies een Onderdeel en Actie. Vul eventueel Vanaf en Tot en met in."
          },
          {
            "title": "Voer de zoekopdracht uit",
            "text": "Klik op Zoeken. Met Vernieuwen laad je de resultaten opnieuw."
          },
          {
            "title": "Lees de logregel",
            "text": "Controleer Tijdstip, Gebruiker, Actie, Onderdeel en Wijziging. Open Details wanneer er meer informatie beschikbaar is."
          },
          {
            "title": "Gebruik de uitkomst",
            "text": "Noteer de relevante handeling en het tijdstip wanneer je een wijziging onderzoekt of aan een collega overdraagt."
          }
        ],
        "check": "De relevante logregel is gevonden en in de juiste context beoordeeld.",
        "tip": "Logtijden worden in Nederlandse tijd getoond. Alleen acties sinds de ingebruikname van dit log zijn vastgelegd; het log draait geen wijzigingen terug."
      }
    ]
  },
  {
    "path": "/admin/instellingen",
    "title": "Instellingen",
    "intro": "Beheer de algemene uitgangspunten voor klantformulieren en de implementatiebegroting.",
    "sections": [
      {
        "title": "Instellingen",
        "steps": [
          {
            "title": "Open Instellingen",
            "text": "Ga via Admin naar Instellingen en bekijk de huidige waarden."
          },
          {
            "title": "Beoordeel sms-verificatie",
            "text": "SMS klantenformulier bepaalt of een mobiel nummer en sms-verificatie verplicht zijn voor de implementatie-klantpagina en het acceptatieformulier retourpinnen."
          },
          {
            "title": "Stel het dagbudget in",
            "text": "Vul Aantal uur per implementatie per dag in volgens de afgesproken werkwijze. Dit wordt gebruikt bij de implementatieplanning en begroting."
          },
          {
            "title": "Bewaar de wijziging",
            "text": "Klik op Opslaan en wacht op de bevestiging onder de knop."
          },
          {
            "title": "Controleer het gevolg",
            "text": "Bekijk een relevante implementatie of het klantformulier om te controleren of de instelling correct wordt toegepast."
          }
        ],
        "check": "De bedoelde algemene instellingen zijn opgeslagen en gecontroleerd.",
        "tip": "Wijzig deze instellingen alleen als dit organisatorisch is afgesproken. Ze gelden breder dan je eigen schermweergave."
      }
    ]
  },
  {
    "path": "/testen/relaties",
    "title": "Relaties testen",
    "intro": "Controleer relatiegegevens in de Smart Trade-testadministratie.",
    "sections": [
      {
        "title": "Gegevens ophalen en controleren",
        "steps": [
          {
            "title": "Kies een controle",
            "text": "Gebruik Zoeken en Groep om de beschikbare routes voor relatiegegevens te vinden. Klik op de route die je wilt controleren."
          },
          {
            "title": "Vul de aanvraag in",
            "text": "Vul eventuele ID-velden en de Querystring in. Laat If-Modified-Since en If-None-Match leeg tenzij je bewust een wijzigingscontrole test."
          },
          {
            "title": "Voer de test uit",
            "text": "Klik op Test uitvoeren. Wacht tot de response en de status zichtbaar zijn."
          },
          {
            "title": "Bekijk de uitkomst",
            "text": "Gebruik Tabel, JSON en Headers om de gegevens te beoordelen. Met URL kopieer je de uitgevoerde aanvraag; met JSON of CSV download je het resultaat."
          }
        ],
        "check": "De response hoort bij de gekozen route en de bedoelde testgegevens. Noteer bij een fout de status en de uitgevoerde aanvraag.",
        "tip": "Deze controles gebruiken de aparte testadministratie. Bovenaan staat ook een aanmaakformulier. Gebruik dat alleen voor een bewuste test; daarmee worden nieuwe testgegevens opgeslagen."
      }
    ]
  },
  {
    "path": "/testen/orders",
    "title": "Orders testen",
    "intro": "Controleer ordergegevens in de Smart Trade-testadministratie.",
    "sections": [
      {
        "title": "Gegevens ophalen en controleren",
        "steps": [
          {
            "title": "Kies een controle",
            "text": "Gebruik Zoeken en Groep om de beschikbare routes voor ordergegevens te vinden. Klik op de route die je wilt controleren."
          },
          {
            "title": "Vul de aanvraag in",
            "text": "Vul eventuele ID-velden en de Querystring in. Laat If-Modified-Since en If-None-Match leeg tenzij je bewust een wijzigingscontrole test."
          },
          {
            "title": "Voer de test uit",
            "text": "Klik op Test uitvoeren. Wacht tot de response en de status zichtbaar zijn."
          },
          {
            "title": "Bekijk de uitkomst",
            "text": "Gebruik Tabel, JSON en Headers om de gegevens te beoordelen. Met URL kopieer je de uitgevoerde aanvraag; met JSON of CSV download je het resultaat."
          }
        ],
        "check": "De response hoort bij de gekozen route en de bedoelde testgegevens. Noteer bij een fout de status en de uitgevoerde aanvraag.",
        "tip": "Deze controles gebruiken de aparte testadministratie. Bovenaan staat ook een aanmaakformulier. Gebruik dat alleen voor een bewuste test; daarmee worden nieuwe testgegevens opgeslagen."
      }
    ]
  },
  {
    "path": "/testen/assets",
    "title": "Assets testen",
    "intro": "Controleer assets en assetklassen in de Smart Trade-testadministratie.",
    "sections": [
      {
        "title": "Gegevens ophalen en controleren",
        "steps": [
          {
            "title": "Kies een controle",
            "text": "Gebruik Zoeken en Groep om de beschikbare routes voor assets en assetklassen te vinden. Klik op de route die je wilt controleren."
          },
          {
            "title": "Vul de aanvraag in",
            "text": "Vul eventuele ID-velden en de Querystring in. Laat If-Modified-Since en If-None-Match leeg tenzij je bewust een wijzigingscontrole test."
          },
          {
            "title": "Voer de test uit",
            "text": "Klik op Test uitvoeren. Wacht tot de response en de status zichtbaar zijn."
          },
          {
            "title": "Bekijk de uitkomst",
            "text": "Gebruik Tabel, JSON en Headers om de gegevens te beoordelen. Met URL kopieer je de uitgevoerde aanvraag; met JSON of CSV download je het resultaat."
          }
        ],
        "check": "De response hoort bij de gekozen route en de bedoelde testgegevens. Noteer bij een fout de status en de uitgevoerde aanvraag.",
        "tip": "Deze controles gebruiken de aparte testadministratie."
      }
    ]
  }
];

export const ACCOUNT_HELP: HelpSection = {
  "title": "Account en opmaak",
  "steps": [
    {
      "title": "Open het menu",
      "text": "Klik rechtsboven op het tandwieltje. Controleer het getoonde e-mailadres en je rol."
    },
    {
      "title": "Kies een opmaakprofiel",
      "text": "Klap Opmaakprofiel open en klik op de gewenste stijl. Je kunt kiezen uit Standaard, Klantstijl, Neon, Corporate Modern, Modern Tech en Warm B2B."
    },
    {
      "title": "Controleer je keuze",
      "text": "De actieve stijl is gemarkeerd. Klik buiten het menu om verder te werken; de keuze wordt voor jouw account in deze browser onthouden."
    },
    {
      "title": "Wijzig je wachtwoord",
      "text": "Kies Wachtwoord wijzigen. Vul Nieuw wachtwoord en Herhaal nieuw wachtwoord in en klik op Wachtwoord opslaan. Log daarna opnieuw in als daarom wordt gevraagd."
    },
    {
      "title": "Log uit wanneer je klaar bent",
      "text": "Open opnieuw het tandwieltje en klik op Uitloggen. Controleer dat je bent afgemeld."
    }
  ],
  "check": "Je persoonlijke opmaak of accountactie is uitgevoerd en gecontroleerd."
};

export function getPageHelp(pathname: string): PageHelp | null {
  // Public customer pages and authentication screens have no internal navigation/help.
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const exact = PAGE_HELP.find(page => page.path === path);
  if (exact) return exact;
  if (path === "/admin") return PAGE_HELP.find(page => page.path === "/gebruikers")!;
  if (path === "/api-koppeling-test" || path.startsWith("/testen/")) {
    return PAGE_HELP.find(page => page.path === "/testen")!;
  }
  return PAGE_HELP.find(page => page.path.endsWith("/") && page.path !== "/" && path.startsWith(page.path)) ?? null;
}
