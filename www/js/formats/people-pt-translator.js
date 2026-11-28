// Tradutor de nomes e locais bíblicos (KJV/Inglês -> Português ARA/ARC/NVI)
// para o banco peopledata.mybible, com índice reverso para pesquisa em português.

const EXACT_NAME_MAP = {
  // Trindade, Criação e Patriarcas
  'God': 'Deus',
  'Jesus': 'Jesus',
  'Jesus Christ': 'Jesus Cristo',
  'Adam': 'Adão',
  'Eve': 'Eva',
  'Cain': 'Caim',
  'Abel': 'Abel',
  'Seth': 'Sete',
  'Enos': 'Enos',
  'Enosh': 'Enos',
  'Cainan': 'Cainã',
  'Kenan': 'Cainã',
  'Mahalaleel': 'Maalalel',
  'Mahalalel': 'Maalalel',
  'Jared': 'Jarede',
  'Enoch': 'Enoque',
  'Methuselah': 'Matusalém',
  'Methusael': 'Metusael',
  'Mehujael': 'Meujael',
  'Irad': 'Irade',
  'Lamech': 'Lameque',
  'Adah': 'Ada',
  'Zillah': 'Zilá',
  'Jabal': 'Jabal',
  'Jubal': 'Jubal',
  'Tubal-cain': 'Tubalcaim',
  'Naamah': 'Naamá',
  'Noah': 'Noé',
  'Shem': 'Sem',
  'Ham': 'Cam',
  'Japheth': 'Jafé',
  'Gomer': 'Gômer',
  'Magog': 'Magogue',
  'Madai': 'Madai',
  'Javan': 'Javã',
  'Tubal': 'Tubal',
  'Meshech': 'Meseque',
  'Tiras': 'Tiras',
  'Ashkenaz': 'Asquenaz',
  'Riphath': 'Rifate',
  'Togarmah': 'Togarma',
  'Elishah': 'Elisá',
  'Tarshish': 'Társis',
  'Kittim': 'Quitim',
  'Dodanim': 'Dodanim',
  'Cush': 'Cuxe',
  'Mizraim': 'Mizraim',
  'Phut': 'Pute',
  'Canaan': 'Canaã',
  'Nimrod': 'Ninrode',
  'Seba': 'Sebá',
  'Havilah': 'Havilá',
  'Sabtah': 'Sabtá',
  'Raamah': 'Raamá',
  'Sabtecha': 'Sabtecá',
  'Sheba': 'Sabá',
  'Dedan': 'Dedã',
  'Zidon': 'Sidom',
  'Heth': 'Hete',
  'Jebusite': 'Jebuseu',
  'Amorite': 'Amorreu',
  'Girgasite': 'Girgaseu',
  'Hivite': 'Heveu',
  'Arkite': 'Arqueu',
  'Sinite': 'Sineu',
  'Arvadite': 'Arvadeu',
  'Zemarite': 'Zemareu',
  'Hamathite': 'Hamateu',
  'Elam': 'Elão',
  'Asshur': 'Assur',
  'Arphaxad': 'Arfaxade',
  'Lud': 'Lude',
  'Aram': 'Arã',
  'Uz': 'Uz',
  'Hul': 'Hul',
  'Gether': 'Géter',
  'Mash': 'Más',
  'Salah': 'Salá',
  'Eber': 'Éber',
  'Peleg': 'Pelegue',
  'Joktan': 'Joctã',
  'Ophir': 'Ofir',
  'Reu': 'Reú',
  'Serug': 'Serugue',
  'Nahor': 'Naor',
  'Terah': 'Terá',
  'Haran': 'Harã',
  'Abram': 'Abrão',
  'Abraham': 'Abraão',
  'Sarai': 'Sarai',
  'Sarah': 'Sara',
  'Hagar': 'Agar',
  'Keturah': 'Quetura',
  'Lot': 'Ló',
  'Milcah': 'Milca',
  'Iscah': 'Iscá',
  'Bethuel': 'Betuel',
  'Laban': 'Labão',
  'Rebekah': 'Rebeca',
  'Ishmael': 'Ismael',
  'Isaac': 'Isaque',
  'Esau': 'Esaú',
  'Jacob': 'Jacó',
  'Israel': 'Israel',
  'Leah': 'Lia',
  'Rachel': 'Raquel',
  'Bilhah': 'Bila',
  'Zilpah': 'Zilpa',
  'Moab': 'Moabe',
  'Ben-ammi': 'Ben-Ami',
  'Midian': 'Midiã',
  'Zimran': 'Zinrã',
  'Jokshan': 'Jocsã',
  'Medan': 'Medã',
  'Ishbak': 'Isbaque',
  'Shuah': 'Suá',
  'Melchizedek': 'Melquisedeque',
  'Abimelech': 'Abimeleque',
  'Ephron': 'Efrom',
  'Eliezer': 'Eliézer',

  // Doze Tribos e Êxodo
  'Reuben': 'Rúben',
  'Simeon': 'Simeão',
  'Levi': 'Levi',
  'Judah': 'Judá',
  'Dan': 'Dã',
  'Naphtali': 'Naftali',
  'Gad': 'Gade',
  'Asher': 'Aser',
  'Issachar': 'Issacar',
  'Zebulun': 'Zebulom',
  'Joseph': 'José',
  'Benjamin': 'Benjamim',
  'Dinah': 'Diná',
  'Tamar': 'Tamar',
  'Er': 'Er',
  'Onan': 'Onã',
  'Shelah': 'Selá',
  'Pharez': 'Perez',
  'Perez': 'Perez',
  'Zerah': 'Zerá',
  'Hezron': 'Esrom',
  'Hamul': 'Hamul',
  'Asenath': 'Asenate',
  'Potiphar': 'Potifar',
  'Poti-pherah': 'Potífera',
  'Manasseh': 'Manassés',
  'Ephraim': 'Efraim',
  'Gershon': 'Gérson',
  'Gershom': 'Gérson',
  'Kohath': 'Coate',
  'Merari': 'Merari',
  'Amram': 'Anrão',
  'Jochebed': 'Joquebede',
  'Miriam': 'Miriã',
  'Aaron': 'Arão',
  'Moses': 'Moisés',
  'Zipporah': 'Zípora',
  'Jethro': 'Jetro',
  'Hobab': 'Hobabe',
  'Reuel': 'Reuel',
  'Pharaoh': 'Faraó',
  'Nadab': 'Nadabe',
  'Abihu': 'Abiú',
  'Eleazar': 'Eleazar',
  'Ithamar': 'Itamar',
  'Phinehas': 'Fineias',
  'Elisheba': 'Eliseba',
  'Hur': 'Hur',
  'Bezaleel': 'Bezalel',
  'Aholiab': 'Aoliabe',
  'Korah': 'Corá',
  'Dathan': 'Datã',
  'Abiram': 'Abirão',
  'Balak': 'Balaque',
  'Balaam': 'Balaão',
  'Beor': 'Beor',
  'Zelophehad': 'Zelofeade',
  'Mahlah': 'Maalá',
  'Hoglah': 'Hogla',
  'Tirzah': 'Tirza',
  'Amalek': 'Amaleque',
  'Eliphaz': 'Elifaz',
  'Seir': 'Seir',
  'Sihon': 'Seom',
  'Og': 'Ogue',

  // Conquista, Juízes e Rute
  'Joshua': 'Josué',
  'Nun': 'Num',
  'Caleb': 'Calebe',
  'Jephunneh': 'Jefoné',
  'Rahab': 'Raabe',
  'Achan': 'Acã',
  'Achsah': 'Acsa',
  'Achsa': 'Acsa',
  'Othniel': 'Otniel',
  'Ehud': 'Eúde',
  'Eglon': 'Eglom',
  'Shamgar': 'Sangar',
  'Deborah': 'Débora',
  'Barak': 'Baraque',
  'Sisera': 'Sísera',
  'Jael': 'Jael',
  'Jabin': 'Jabim',
  'Gideon': 'Gideão',
  'Jerubbaal': 'Jerubaal',
  'Jerubbesheth': 'Jerubesete',
  'Jotham': 'Jotão',
  'Tola': 'Tola',
  'Jair': 'Jair',
  'Jephthah': 'Jefté',
  'Ibzan': 'Ibsã',
  'Elon': 'Elom',
  'Abdon': 'Abdom',
  'Manoah': 'Manoá',
  'Samson': 'Sansão',
  'Delilah': 'Dalila',
  'Micah': 'Mica',
  'Elimelech': 'Elimeleque',
  'Naomi': 'Noemi',
  'Mahlon': 'Malom',
  'Chilion': 'Quiliom',
  'Orpah': 'Orfa',
  'Ruth': 'Rute',
  'Boaz': 'Boaz',
  'Salmon': 'Salmom',
  'Obed': 'Obede',
  'Jesse': 'Jessé',
  'Ram': 'Rão',
  'Amminadab': 'Aminadabe',
  'Nahshon': 'Naassom',

  // Reis, Profetas e Exílio
  'Elkanah': 'Elcana',
  'Hannah': 'Ana',
  'Peninnah': 'Penina',
  'Eli': 'Eli',
  'Hophni': 'Hofni',
  'Ichabod': 'Icabode',
  'Samuel': 'Samuel',
  'Joel': 'Joel',
  'Abiah': 'Abias',
  'Abijah': 'Abias',
  'Kish': 'Quis',
  'Saul': 'Saul',
  'Abner': 'Abner',
  'Ner': 'Ner',
  'Jonathan': 'Jônatas',
  'Michal': 'Mical',
  'Merab': 'Merabe',
  'Ish-bosheth': 'Isbosete',
  'Mephibosheth': 'Mefibosete',
  'Rizpah': 'Rispa',
  'Ahinoam': 'Ainoã',
  'Goliath': 'Golias',
  'Agag': 'Agague',
  'Achish': 'Aquis',
  'Doeg': 'Doegue',
  'Ahimelech': 'Aimeleque',
  'Abiathar': 'Abiatar',
  'Ahitub': 'Aitube',
  'Zadok': 'Zadoque',
  'Nabal': 'Nabal',
  'Abigail': 'Abigail',
  'David': 'Davi',
  'Eliab': 'Eliabe',
  'Abinadab': 'Abinadabe',
  'Shammah': 'Samá',
  'Zeruiah': 'Zeruia',
  'Joab': 'Joabe',
  'Abishai': 'Abisai',
  'Asahel': 'Asael',
  'Amasa': 'Amasa',
  'Amnon': 'Amnom',
  'Absalom': 'Absalão',
  'Adonijah': 'Adonias',
  'Uriah': 'Urias',
  'Bathsheba': 'Bate-Seba',
  'Nathan': 'Natã',
  'Gad': 'Gade',
  'Solomon': 'Salomão',
  'Hiram': 'Hirão',
  'Huram': 'Hurão',
  'Ahithophel': 'Aitofel',
  'Hushai': 'Husai',
  'Shimei': 'Simei',
  'Ziba': 'Ziba',
  'Barzillai': 'Barzilai',
  'Benaiah': 'Benaia',
  'Abishag': 'Abisague',
  'Uzzah': 'Uzá',
  'Obed-edom': 'Obede-Edom',
  'Asaph': 'Asafe',
  'Heman': 'Hemã',
  'Jeduthun': 'Jedutum',
  'Ethan': 'Etã',
  'Rehoboam': 'Roboão',
  'Jeroboam': 'Jeroboão',
  'Nebat': 'Nebate',
  'Asa': 'Asa',
  'Jehoshaphat': 'Josafá',
  'Jehoram': 'Jeorão',
  'Joram': 'Jorão',
  'Ahaziah': 'Acazias',
  'Athaliah': 'Atalia',
  'Jehoiada': 'Joiada',
  'Jehosheba': 'Jeoseba',
  'Jehoshabeath': 'Jeosabeate',
  'Joash': 'Joás',
  'Jehoash': 'Jeoás',
  'Amaziah': 'Amazias',
  'Uzziah': 'Uzias',
  'Azariah': 'Azarias',
  'Ahaz': 'Acaz',
  'Hezekiah': 'Ezequias',
  'Amon': 'Amom',
  'Josiah': 'Josias',
  'Hilkiah': 'Hilquias',
  'Huldah': 'Hulda',
  'Shaphan': 'Safã',
  'Jehoahaz': 'Jeoacaz',
  'Jehoiakim': 'Jeoaquim',
  'Eliakim': 'Eliaquim',
  'Jehoiachin': 'Joaquim',
  'Jeconiah': 'Jeconias',
  'Coniah': 'Conias',
  'Zedekiah': 'Zedequias',
  'Gedaliah': 'Gedalias',
  'Baasha': 'Baasa',
  'Elah': 'Elá',
  'Zimri': 'Zinri',
  'Omri': 'Onri',
  'Ahab': 'Acabe',
  'Jezebel': 'Jezabel',
  'Ethbaal': 'Etbaal',
  'Obadiah': 'Obadias',
  'Naboth': 'Nabote',
  'Micaiah': 'Micaías',
  'Elijah': 'Elias',
  'Elisha': 'Eliseu',
  'Gehazi': 'Geazi',
  'Naaman': 'Naamã',
  'Ben-hadad': 'Ben-Hadade',
  'Hazael': 'Hazael',
  'Jehu': 'Jeú',
  'Nimshi': 'Ninsi',
  'Menahem': 'Menaém',
  'Pekahiah': 'Pecaías',
  'Pekah': 'Peca',
  'Hoshea': 'Oseias',
  'Shalmaneser': 'Salmaneser',
  'Tiglath-pileser': 'Tiglate-Pileser',
  'Sennacherib': 'Senaqueribe',
  'Esar-haddon': 'Esar-Hadom',
  'Merodach-baladan': 'Merodaque-Baladã',
  'Nebuchadnezzar': 'Nabucodonosor',
  'Belshazzar': 'Belsazar',
  'Cyrus': 'Ciro',
  'Darius': 'Dario',
  'Ahasuerus': 'Assuero',
  'Artaxerxes': 'Artaxerxes',
  'Vashti': 'Vasti',
  'Esther': 'Ester',
  'Hadassah': 'Hadassa',
  'Mordecai': 'Mardoqueu',
  'Haman': 'Hamã',
  'Zeresh': 'Zeres',
  'Zerubbabel': 'Zorobabel',
  'Zorobabel': 'Zorobabel',
  'Shealtiel': 'Salatiel',
  'Salathiel': 'Salatiel',
  'Jeshua': 'Jesua',
  'Ezra': 'Esdras',
  'Nehemiah': 'Neemias',
  'Sanballat': 'Sambalate',
  'Tobiah': 'Tobias',
  'Geshem': 'Gesém',
  'Job': 'Jó',
  'Bildad': 'Bildade',
  'Zophar': 'Zofar',
  'Elihu': 'Eliú',
  'Jemima': 'Jemima',
  'Kezia': 'Quezia',
  'Keren-happuch': 'Quéren-Hapuque',
  'Agur': 'Agur',
  'Lemuel': 'Lemuel',
  'Isaiah': 'Isaías',
  'Amoz': 'Amoz',
  'Shear-jashub': 'Sear-Jasube',
  'Maher-shalal-hash-baz': 'Maer-Salal-Hás-Baz',
  'Jeremiah': 'Jeremias',
  'Baruch': 'Baruque',
  'Ebed-melech': 'Ebede-Meleque',
  'Pashur': 'Pasur',
  'Hananiah': 'Hananias',
  'Ezekiel': 'Ezequiel',
  'Buzi': 'Buzi',
  'Daniel': 'Daniel',
  'Belteshazzar': 'Beltessazar',
  'Shadrach': 'Sadraque',
  'Meshach': 'Mesaque',
  'Abed-nego': 'Abede-Nego',
  'Hananiah': 'Hananias',
  'Mishael': 'Misael',
  'Hosea': 'Oseias',
  'Gomer': 'Gômer',
  'Jezreel': 'Jezreel',
  'Lo-ruhamah': 'Lo-Ruama',
  'Lo-ammi': 'Lo-Ami',
  'Amos': 'Amós',
  'Jonah': 'Jonas',
  'Amittai': 'Amitai',
  'Micah': 'Miqueias',
  'Nahum': 'Naum',
  'Habakkuk': 'Habacuque',
  'Zephaniah': 'Sofonias',
  'Haggai': 'Ageu',
  'Zechariah': 'Zacarias',
  'Zachariah': 'Zacarias',
  'Zacharias': 'Zacarias',
  'Malachi': 'Malaquias',
  'Baal': 'Baal',
  'Baal-zebub': 'Belzebu',
  'Ashtoreth': 'Astarote',
  'Ornan': 'Ornã',
  'Araunah': 'Araúna',
  'Jabez': 'Jabez',
  'Bera': 'Bera',
  'Birsha': 'Birsa',
  'Amraphel': 'Anrafel',
  'Arioch': 'Arioque',
  'Chedorlaomer': 'Quedorlaomer',
  'Tidal': 'Tidal',
  'Mamre': 'Manre',
  'Eshcol': 'Escol',
  'Aner': 'Aner',

  // Novo Testamento
  'Mary': 'Maria',
  'Elizabeth': 'Isabel',
  'Elisabeth': 'Isabel',
  'John': 'João',
  'John the Baptist': 'João Batista',
  'Anna': 'Ana',
  'Phanuel': 'Fanuel',
  'Herod': 'Herodes',
  'Archelaus': 'Arquelau',
  'Herodias': 'Herodias',
  'Salome': 'Salomé',
  'Augustus': 'Augusto',
  'Tiberius': 'Tibério',
  'Caesar': 'César',
  'Quirinius': 'Quirino',
  'Cyrenius': 'Quirino',
  'Pilate': 'Pilatos',
  'Pontius Pilate': 'Pôncio Pilatos',
  'Annas': 'Anás',
  'Caiaphas': 'Caifás',
  'Barabbas': 'Barrabás',
  'Simon': 'Simão',
  'Simon Peter': 'Simão Pedro',
  'Peter': 'Pedro',
  'Cephas': 'Cefas',
  'Andrew': 'André',
  'James': 'Tiago',
  'Zebedee': 'Zebedeu',
  'Philip': 'Filipe',
  'Bartholomew': 'Bartolomeu',
  'Nathanael': 'Natanael',
  'Matthew': 'Mateus',
  'Thomas': 'Tomé',
  'Alphaeus': 'Alfeu',
  'Thaddaeus': 'Tadeu',
  'Lebbaeus Thaddaeus': 'Lebeus Tadeu',
  'Jude': 'Judas',
  'Judas': 'Judas',
  'Judas Iscariot': 'Judas Iscariotes',
  'Matthias': 'Matias',
  'Joses': 'José',
  'Nicodemus': 'Nicodemos',
  'Lazarus': 'Lázaro',
  'Martha': 'Marta',
  'Mary Magdalene': 'Maria Madalena',
  'Zacchaeus': 'Zaqueu',
  'Bartimaeus': 'Bartimeu',
  'Timaeus': 'Timeu',
  'Jairus': 'Jairo',
  'Malchus': 'Malco',
  'Cleopas': 'Cléopas',
  'Joanna': 'Joana',
  'Susanna': 'Susana',
  'Joseph of Arimathea': 'José de Arimateia',
  'Rufus': 'Rufo',
  'Alexander': 'Alexandre',
  'Stephen': 'Estêvão',
  'Barnabas': 'Barnabé',
  'Ananias': 'Ananias',
  'Sapphira': 'Safira',
  'Gamaliel': 'Gamaliel',
  'Cornelius': 'Cornélio',
  'Dorcas': 'Dorcas',
  'Tabitha': 'Tabita',
  'Agabus': 'Ágabo',
  'Mark': 'Marcos',
  'John Mark': 'João Marcos',
  'Luke': 'Lucas',
  'Theophilus': 'Teófilo',
  'Paul': 'Paulo',
  'Silas': 'Silas',
  'Silvanus': 'Silvano',
  'Timothy': 'Timóteo',
  'Lois': 'Loide',
  'Eunice': 'Eunice',
  'Titus': 'Tito',
  'Lydia': 'Lídia',
  'Jason': 'Jasom',
  'Aquila': 'Áquila',
  'Priscilla': 'Priscila',
  'Prisca': 'Prisca',
  'Apollos': 'Apolo',
  'Crispus': 'Crispo',
  'Sosthenes': 'Sóstenes',
  'Gallio': 'Gálio',
  'Demetrius': 'Demétrio',
  'Gaius': 'Gaio',
  'Aristarchus': 'Aristarco',
  'Eutychus': 'Êutico',
  'Tychicus': 'Tíquico',
  'Trophimus': 'Trófimo',
  'Felix': 'Félix',
  'Drusilla': 'Drusila',
  'Festus': 'Festo',
  'Agrippa': 'Agripa',
  'Bernice': 'Berenice',
  'Claudius': 'Cláudio',
  'Claudius Lysias': 'Cláudio Lísias',
  'Julius': 'Júlio',
  'Publius': 'Públio',
  'Phoebe': 'Febe',
  'Epaphroditus': 'Epafrodito',
  'Epaphras': 'Epafras',
  'Onesimus': 'Onésimo',
  'Philemon': 'Filemom',
  'Apphia': 'Áfia',
  'Archippus': 'Arquipo',
  'Demas': 'Demas',
  'Onesiphorus': 'Onesíforo',
  'Hymenaeus': 'Himeneu',
  'Philetus': 'Fileto',
  'Diotrephes': 'Diótrefes',
  'Antipas': 'Antipas',
  'Apollyon': 'Apoliom',
  'Elymas': 'Elimas',
  'Bar-jesus': 'Barjesus',
  'Aeneas': 'Eneias',
  'Aretas': 'Aretas',
  'Andronicus': 'Andrônico',
  'Junia': 'Júnia',
  'Amplias': 'Amplíato',
  'Apelles': 'Apeles',
  'Aristobulus': 'Aristóbulo',
  'Asyncritus': 'Asíncrito',
  'Artemas': 'Ártemas',
  'Blastus': 'Blasto',
  'Achaicus': 'Acaico',
  'Jannes': 'Janes',
  'Jambres': 'Jambres',
  'Abiud': 'Abiúde',
  'Azor': 'Azor',
  'Sadoc': 'Sadoque',
  'Achim': 'Aquim',
  'Eliud': 'Eliúde',
  'Matthan': 'Matã',
  'Matthat': 'Matate',
  'Heli': 'Eli',
  'Melchi': 'Melqui',
  'Janna': 'Janai',
  'Mattathias': 'Matatias',
  'Naum': 'Naum',
  'Esli': 'Esli',
  'Nagge': 'Nagai',
  'Maath': 'Maate',
  'Semei': 'Semeí',
  'Juda': 'Judá',
  'Rhesa': 'Resa',
  'Neri': 'Neri',
  'Addi': 'Adi',
  'Cosam': 'Cosã',
  'Elmodam': 'Elmadã',
  'Jose': 'Josué',
  'Jorim': 'Jorim',
  'Jonan': 'Jonã',
  'Melea': 'Meleá',
  'Menan': 'Mená',
  'Mattatha': 'Matatá',
  'Jonas': 'Jonas'
};

const EXACT_PLACE_MAP = {
  'Eden': 'Éden',
  'East of Eden': 'Oriente do Éden',
  'Egypt': 'Egito',
  'Jerusalem': 'Jerusalém',
  'Bethlehem': 'Belém',
  'Nazareth': 'Nazaré',
  'Hebron': 'Hebrom',
  'Babylon': 'Babilônia',
  'Ur': 'Ur',
  'Haran': 'Harã',
  'Canaan': 'Canaã',
  'Mt. Hor': 'Monte Hor',
  'Mount Hor': 'Monte Hor',
  'Mt. Nebo': 'Monte Nebo',
  'Mount Nebo': 'Monte Nebo',
  'Mt. Sinai': 'Monte Sinai',
  'Mount Sinai': 'Monte Sinai',
  'Sinai': 'Sinai',
  'Gibeon': 'Gibeom',
  'Samaria': 'Samaria',
  'Damascus': 'Damasco',
  'Nineveh': 'Nínive',
  'Galilee': 'Galileia',
  'Judea': 'Judeia',
  'Judaea': 'Judeia',
  'Capernaum': 'Cafarnaum',
  'Bethany': 'Betânia',
  'Jericho': 'Jericó',
  'Beersheba': 'Berseba',
  'Bethel': 'Betel',
  'Shechem': 'Siquém',
  'Shiloh': 'Siló',
  'Ramah': 'Ramá',
  'Gath': 'Gate',
  'Gaza': 'Gaza',
  'Tyre': 'Tiro',
  'Sidon': 'Sidom',
  'Antioch': 'Antioquia',
  'Tarsus': 'Tarso',
  'Rome': 'Roma',
  'Ephesus': 'Éfeso',
  'Corinth': 'Corinto',
  'Athens': 'Atenas',
  'Philippi': 'Filipos',
  'Thessalonica': 'Tessalônica',
  'Cyprus': 'Chipre',
  'Crete': 'Creta',
  'Patmos': 'Patmos',
  'Midian': 'Midiã',
  'Moab': 'Moabe',
  'Edom': 'Edom',
  'Persia': 'Pérsia',
  'Susa': 'Susã',
  'Shushan': 'Susã',
  'Wilderness': 'Deserto',
  'Jordan': 'Jordão',
  'Gilead': 'Gileade',
  'Bashan': 'Basã',
  'Goshen': 'Gósen',
  'Philistia': 'Filístia',
  'Assyria': 'Assíria',
  'Syria': 'Síria'
};

const LOWER_NAME_MAP = new Map();
const REVERSE_PT_TO_EN = new Map();

function normalizeKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

for (const [en, pt] of Object.entries(EXACT_NAME_MAP)) {
  LOWER_NAME_MAP.set(en.toLowerCase(), pt);
  const ptKey = normalizeKey(pt);
  if (ptKey) {
    let list = REVERSE_PT_TO_EN.get(ptKey);
    if (!list) {
      list = [];
      REVERSE_PT_TO_EN.set(ptKey, list);
    }
    if (!list.includes(en)) list.push(en);
  }
}

const LOWER_PLACE_MAP = new Map();
for (const [en, pt] of Object.entries(EXACT_PLACE_MAP)) {
  LOWER_PLACE_MAP.set(en.toLowerCase(), pt);
}

const translatedNameCache = new Map();

function transliterateSingleBiblicalName(rawName) {
  const clean = String(rawName || '').trim().replace(/'s$/i, '').replace(/'$/, '');
  if (!clean) return '';

  const exact = LOWER_NAME_MAP.get(clean.toLowerCase());
  if (exact) return exact;

  // Nomes hifenizados (ex.: Ben-hanan, Baal-hanan, Jushab-hesed)
  if (clean.includes('-')) {
    return clean
      .split('-')
      .map((part, idx) => {
        const p = part.trim();
        if (!p) return '';
        const direct = LOWER_NAME_MAP.get(p.toLowerCase());
        if (direct) return idx > 0 ? direct : direct;
        return transliterateSingleBiblicalName(p);
      })
      .join('-');
  }

  let s = clean;

  // Regras sistemáticas KJV -> Português bíblico (ARA/ARC)
  s = s
    .replace(/^Jeh(?=[aeiou])/i, (m) => (m[0] === 'J' ? 'Jeo' : 'jeo'))
    .replace(/Jeoo/g, 'Jeo')
    .replace(/ph/g, 'f')
    .replace(/Ph/g, 'F')
    .replace(/th/g, 't')
    .replace(/Th/g, 'T')
    .replace(/sh/g, 's')
    .replace(/Sh/g, 'S')
    .replace(/ch(?=[ei])/g, 'qu')
    .replace(/Ch(?=[ei])/g, 'Qu')
    .replace(/ch(?=[aou])/g, 'c')
    .replace(/Ch(?=[aou])/g, 'C')
    .replace(/ch$/i, 'que')
    .replace(/ck/g, 'c')
    .replace(/kk/g, 'c')
    .replace(/k(?=[ei])/g, 'qu')
    .replace(/K(?=[ei])/g, 'Qu')
    .replace(/k(?=[aou])/g, 'c')
    .replace(/K(?=[aou])/g, 'C')
    .replace(/k$/i, 'que')
    .replace(/y(?=[aeiou])/gi, 'i')
    .replace(/([bcdfghjklmnpqrstvwxz])y/gi, '$1i')
    .replace(/iah$/i, 'ias')
    .replace(/jah$/i, 'ias')
    .replace(/aiah$/i, 'aias')
    .replace(/eiah$/i, 'eias')
    .replace(/iah(?=-)/gi, 'ias')
    .replace(/ah$/i, 'a')
    .replace(/eh$/i, 'e')
    .replace(/oh$/i, 'o')
    .replace(/uh$/i, 'u')
    .replace(/([^s])h$/i, '$1')
    .replace(/ee/g, 'e')
    .replace(/aa/g, 'a')
    .replace(/ll/g, 'l')
    .replace(/mm/g, 'm')
    .replace(/nn/g, 'n')
    .replace(/pp/g, 'p')
    .replace(/bb/g, 'b')
    .replace(/dd/g, 'd')
    .replace(/tt/g, 't')
    .replace(/zz/g, 'z')
    .replace(/cc/g, 'c')
    .replace(/gg/g, 'g')
    .replace(/on$/i, 'om')
    .replace(/an$/i, 'ã')
    .replace(/([aeiou])m$/i, '$1m');

  // Evita transformar palavras curtas demais em algo estranho (ex.: "On", "Dan", "Man")
  if (clean.length <= 3 && !LOWER_NAME_MAP.has(clean.toLowerCase())) {
    return clean;
  }

  return s.charAt(0).toUpperCase() + s.slice(1);
}

function translateAndSeparatedNames(str) {
  const parts = String(str || '')
    .split(/\s+and\s+/i)
    .map((p) => translatePersonName(p.trim()))
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  if (parts.length === 2) return `${parts[0]} e ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

/**
 * Traduz qualquer nome de pessoa do banco peopledata.mybible para o português bíblico.
 */
export function translatePersonName(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';

  if (translatedNameCache.has(clean)) {
    return translatedNameCache.get(clean);
  }

  let result = '';

  // 1. Casos especiais descritivos do banco
  const low = clean.toLowerCase();
  if (low === 'the giant in gath') {
    result = 'O gigante de Gate';
  } else if (low === 'man of great stature') {
    result = 'Homem de grande estatura';
  } else if (LOWER_NAME_MAP.has(low)) {
    result = LOWER_NAME_MAP.get(low);
  } else {
    // 2. Padrões familiares descritivos: "Daughter of X - Older", "Son of X", "Father of A and B", "Wife of X", "Sister of X"
    let m = /^Daughter of (.+?)\s*-\s*(Older|Younger)$/i.exec(clean);
    if (m) {
      const qual = m[2].toLowerCase() === 'older' ? 'Mais Velha' : 'Mais Nova';
      result = `Filha de ${translatePersonName(m[1])} (${qual})`;
    } else if ((m = /^Daughters of (.+)$/i.exec(clean))) {
      result = `Filhas de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Daughter of (.+)$/i.exec(clean))) {
      result = `Filha de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Sons of (.+)$/i.exec(clean))) {
      result = `Filhos de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Son of (.+)$/i.exec(clean))) {
      result = `Filho de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Father of (.+)$/i.exec(clean))) {
      result = `Pai de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Mother of (.+)$/i.exec(clean))) {
      result = `Mãe de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Wife of (.+)$/i.exec(clean))) {
      result = `Esposa de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Sister of (.+)$/i.exec(clean))) {
      result = `Irmã de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^Brother of (.+)$/i.exec(clean))) {
      result = `Irmão de ${translateAndSeparatedNames(m[1])}`;
    } else if ((m = /^(.+?) of (.+)$/i.exec(clean))) {
      result = `${translatePersonName(m[1])} de ${translatePlaceName(m[2])}`;
    } else if (clean.includes(' ')) {
      result = clean
        .split(/\s+/)
        .map((token) => transliterateSingleBiblicalName(token))
        .join(' ');
    } else {
      result = transliterateSingleBiblicalName(clean);
    }
  }

  translatedNameCache.set(clean, result);
  return result;
}

/**
 * Traduz locais de nascimento/morte presentes em peopledata.mybible.
 */
export function translatePlaceName(rawPlace) {
  const clean = String(rawPlace || '').trim();
  if (!clean) return '';
  const direct = LOWER_PLACE_MAP.get(clean.toLowerCase());
  if (direct) return direct;

  let m = /^East of (.+)$/i.exec(clean);
  if (m) return `Oriente de ${translatePlaceName(m[1])}`;
  m = /^West of (.+)$/i.exec(clean);
  if (m) return `Ocidente de ${translatePlaceName(m[1])}`;
  m = /^North of (.+)$/i.exec(clean);
  if (m) return `Norte de ${translatePlaceName(m[1])}`;
  m = /^South of (.+)$/i.exec(clean);
  if (m) return `Sul de ${translatePlaceName(m[1])}`;
  m = /^(?:Mt\.|Mount)\s+(.+)$/i.exec(clean);
  if (m) return `Monte ${translatePlaceName(m[1])}`;

  return transliterateSingleBiblicalName(clean);
}

/**
 * Expande um termo de busca digitado em português (ex.: "Abraão", "Moisés", "Davi")
 * para incluir os equivalentes em inglês presentes no SQLite (ex.: "Abraham", "Moses", "David").
 */
export function expandPeopleSearchTerms(rawQuery) {
  const clean = String(rawQuery || '').trim();
  if (!clean) return [];

  const out = [];
  const pushUnique = (val) => {
    const v = String(val || '').trim();
    if (!v) return;
    if (!out.some((x) => x.toLowerCase() === v.toLowerCase())) {
      out.push(v);
    }
  };

  pushUnique(clean);

  const normQ = normalizeKey(clean);
  if (!normQ) return out;

  // 1. Correspondência exata ou por prefixo no mapa reverso PT -> EN
  if (REVERSE_PT_TO_EN.has(normQ)) {
    for (const en of REVERSE_PT_TO_EN.get(normQ)) pushUnique(en);
  }

  if (normQ.length >= 2) {
    for (const [ptKey, enList] of REVERSE_PT_TO_EN.entries()) {
      if (ptKey.includes(normQ)) {
        for (const en of enList) {
          pushUnique(en);
          if (out.length >= 12) return out;
        }
      }
    }
  }

  // 2. Regras simples reversas PT -> EN para nomes raros
  const ascii = normQ;
  if (ascii !== clean.toLowerCase()) {
    pushUnique(ascii);
  }
  if (/ias$/.test(ascii)) {
    pushUnique(ascii.replace(/ias$/, 'iah'));
    pushUnique(ascii.replace(/ias$/, 'jah'));
  }
  if (/f/.test(ascii)) {
    pushUnique(ascii.replace(/f/g, 'ph'));
  }
  if (/qu/.test(ascii)) {
    pushUnique(ascii.replace(/qu/g, 'ch'));
    pushUnique(ascii.replace(/qu/g, 'k'));
  }
  if (/om$/.test(ascii)) {
    pushUnique(ascii.replace(/om$/, 'on'));
  }

  return out.slice(0, 12);
}
