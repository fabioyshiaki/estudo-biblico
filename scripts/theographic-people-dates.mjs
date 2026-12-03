/**
 * Enriquecimento cronológico de nascimento e morte para personagens bíblicos.
 *
 * Princípios aplicados:
 * 1. Nunca sobrescreve birthYear/deathYear válidos que já existam no Theographic.
 * 2. Quando apenas 1 dos anos existe no Theographic e há idade bíblica literal (age),
 *    calcula o outro ano de forma consistente com a própria cronologia da base.
 * 3. Desambigua homônimos (ex.: Acazias, Zacarias, João, Tiago, Herodes, Maria)
 *    usando livros bíblicos, gênero e epíteto/displayTitle.
 * 4. Complementa também com eventos explícitos de nascimento/morte em events.json
 *    somente quando o nome do personagem aparece diretamente como sujeito do título.
 */

const MAX_ANTEDILUVIAN_AGE = 969;
const MAX_PATRIARCH_AGE = 250;
const MAX_POST_EXODUS_AGE = 145;

const SUPPLEMENTAL_LIFE_DATES = [
  // ==================== ANTEDILUVIANOS & PÓS-DILUVIANOS ====================
  { name: 'Abel', gender: 'M', books: [1], birth: -4001, death: -3875 },
  { name: 'Seth', gender: 'M', books: [1], birth: -3874, death: -2962, age: 912 },
  { name: 'Enosh', aliases: ['Enos'], gender: 'M', books: [1], birth: -3769, death: -2864, age: 905 },
  { name: 'Kenan', aliases: ['Cainan'], gender: 'M', books: [1], birth: -3679, death: -2769, age: 910 },
  { name: 'Mahalalel', gender: 'M', books: [1], birth: -3609, death: -2714, age: 895 },
  { name: 'Jared', gender: 'M', books: [1], birth: -3544, death: -2582, age: 962 },
  { name: 'Enoch', gender: 'M', books: [1], birth: -3382, death: -3017, age: 365 },
  { name: 'Methuselah', gender: 'M', books: [1], birth: -3317, death: -2348, age: 969 },
  { name: 'Lamech', gender: 'M', books: [1], birth: -3130, death: -2353, age: 777 },
  { name: 'Noah', gender: 'M', books: [1], birth: -2948, death: -1998, age: 950 },
  { name: 'Shem', gender: 'M', books: [1], birth: -2446, death: -1846, age: 600 },
  { name: 'Arpachshad', aliases: ['Arphaxad'], gender: 'M', books: [1], birth: -2346, death: -1908, age: 438 },
  { name: 'Shelah', aliases: ['Salah'], gender: 'M', books: [1], birth: -2311, death: -1878, age: 433 },
  { name: 'Eber', gender: 'M', books: [1], birth: -2281, death: -1817, age: 464 },
  { name: 'Peleg', gender: 'M', books: [1], birth: -2247, death: -2008, age: 239 },
  { name: 'Reu', gender: 'M', books: [1], birth: -2217, death: -1978, age: 239 },
  { name: 'Serug', gender: 'M', books: [1], birth: -2185, death: -1955, age: 230 },
  { name: 'Nahor', gender: 'M', books: [1], birth: -2155, death: -2007, age: 148 },
  { name: 'Terah', gender: 'M', books: [1], birth: -2126, death: -1921, age: 205 },

  // ==================== PATRIARCAS, MATRIARCAS & FILHOS DE JACÓ ====================
  { name: 'Abraham', aliases: ['Abram'], gender: 'M', books: [1], birth: -2166, death: -1991, age: 175 },
  { name: 'Sarah', aliases: ['Sarai'], gender: 'F', books: [1], birth: -2156, death: -2029, age: 127 },
  { name: 'Ishmael', gender: 'M', books: [1], birth: -2080, death: -1943, age: 137 },
  { name: 'Isaac', gender: 'M', books: [1], birth: -2066, death: -1886, age: 180 },
  { name: 'Rebekah', gender: 'F', books: [1], birth: -2046, death: -1900 },
  { name: 'Esau', gender: 'M', books: [1], birth: -2006, death: -1870 },
  { name: 'Jacob', aliases: ['Israel'], gender: 'M', books: [1], birth: -2006, death: -1859, age: 147 },
  { name: 'Leah', gender: 'F', books: [1], birth: -1948, death: -1875 },
  { name: 'Rachel', gender: 'F', books: [1], birth: -1945, death: -1900 },
  { name: 'Reuben', gender: 'M', books: [1], birth: -1921, death: -1800 },
  { name: 'Simeon', gender: 'M', books: [1], birth: -1920, death: -1800 },
  { name: 'Levi', gender: 'M', books: [1, 2], birth: -1919, death: -1782, age: 137 },
  { name: 'Judah', gender: 'M', books: [1], birth: -1918, death: -1799 },
  { name: 'Dan', gender: 'M', books: [1], birth: -1917, death: -1795 },
  { name: 'Naphtali', gender: 'M', books: [1], birth: -1916, death: -1795 },
  { name: 'Gad', gender: 'M', books: [1], birth: -1915, death: -1795 },
  { name: 'Asher', gender: 'M', books: [1], birth: -1914, death: -1795 },
  { name: 'Issachar', gender: 'M', books: [1], birth: -1914, death: -1795 },
  { name: 'Zebulun', gender: 'M', books: [1], birth: -1913, death: -1795 },
  { name: 'Dinah', gender: 'F', books: [1], birth: -1912, death: null },
  { name: 'Joseph', gender: 'M', books: [1], birth: -1915, death: -1805, age: 110 },
  { name: 'Benjamin', gender: 'M', books: [1], birth: -1900, death: -1785 },
  { name: 'Manasseh', gender: 'M', books: [1], birth: -1880, death: null },
  { name: 'Ephraim', gender: 'M', books: [1], birth: -1878, death: null },
  { name: 'Kohath', gender: 'M', books: [1, 2], birth: -1880, death: -1747, age: 133 },
  { name: 'Amram', gender: 'M', books: [2, 4], birth: -1620, death: -1483, age: 137 },
  { name: 'Job', gender: 'M', books: [18], birth: -2100, death: -1890 },

  // ==================== ÊXODO, DESERTO E CONQUISTA ====================
  { name: 'Miriam', gender: 'F', books: [2, 4], birth: -1536, death: -1407 },
  { name: 'Aaron', gender: 'M', books: [2, 3, 4], birth: -1529, death: -1406, age: 123 },
  { name: 'Moses', gender: 'M', books: [2, 3, 4, 5], birth: -1526, death: -1406, age: 120 },
  { name: 'Nadab', gender: 'M', books: [2, 3, 4], birth: -1490, death: -1445 },
  { name: 'Abihu', gender: 'M', books: [2, 3, 4], birth: -1488, death: -1445 },
  { name: 'Eleazar', gender: 'M', books: [2, 4, 6], birth: -1485, death: -1375 },
  { name: 'Joshua', gender: 'M', books: [2, 4, 6], birth: -1485, death: -1375, age: 110 },
  { name: 'Caleb', gender: 'M', books: [4, 6], birth: -1484, death: -1380 },
  { name: 'Phinehas', gender: 'M', books: [4, 6, 7], birth: -1460, death: -1350 },
  { name: 'Korah', gender: 'M', books: [4], birth: -1485, death: -1425 },
  { name: 'Balaam', gender: 'M', books: [4, 6], birth: -1470, death: -1406 },
  { name: 'Sihon', gender: 'M', books: [4, 5], birth: null, death: -1406 },
  { name: 'Og', gender: 'M', books: [4, 5], birth: null, death: -1406 },
  { name: 'Achan', gender: 'M', books: [6], birth: null, death: -1406 },
  { name: 'Rahab', gender: 'F', books: [6], birth: -1430, death: null },

  // ==================== JUÍZES E RUTE ====================
  { name: 'Othniel', gender: 'M', books: [6, 7], birth: -1415, death: -1334 },
  { name: 'Ehud', gender: 'M', books: [7], birth: -1350, death: -1255 },
  { name: 'Deborah', gender: 'F', books: [7], birth: -1260, death: -1180 },
  { name: 'Barak', gender: 'M', books: [7], birth: -1255, death: -1185 },
  { name: 'Sisera', gender: 'M', books: [7], birth: null, death: -1209 },
  { name: 'Gideon', aliases: ['Jerubbaal'], gender: 'M', books: [7], birth: -1210, death: -1122 },
  { name: 'Abimelech', gender: 'M', books: [7], birth: -1160, death: -1119 },
  { name: 'Tola', gender: 'M', books: [7], birth: -1165, death: -1096 },
  { name: 'Jair', gender: 'M', books: [7], birth: -1145, death: -1074 },
  { name: 'Jephthah', gender: 'M', books: [7], birth: -1135, death: -1072 },
  { name: 'Ibzan', gender: 'M', books: [7], birth: -1125, death: -1065 },
  { name: 'Elon', gender: 'M', books: [7], birth: -1115, death: -1055 },
  { name: 'Abdon', gender: 'M', books: [7], birth: -1105, death: -1047 },
  { name: 'Samson', gender: 'M', books: [7], birth: -1110, death: -1070 },
  { name: 'Boaz', gender: 'M', books: [8], birth: -1165, death: -1095 },
  { name: 'Ruth', gender: 'F', books: [8], birth: -1145, death: -1075 },
  { name: 'Naomi', gender: 'F', books: [8], birth: -1175, death: -1105 },
  { name: 'Obed', gender: 'M', books: [8], birth: -1115, death: -1040 },
  { name: 'Jesse', gender: 'M', books: [8, 9], birth: -1085, death: -1005 },
  { name: 'Eli', gender: 'M', books: [9], birth: -1168, death: -1070, age: 98 },
  { name: 'Hophni', gender: 'M', books: [9], birth: -1120, death: -1070 },
  { name: 'Phinehas', gender: 'M', books: [9], birth: -1118, death: -1070 },
  { name: 'Hannah', gender: 'F', books: [9], birth: -1130, death: -1060 },
  { name: 'Samuel', gender: 'M', books: [9], birth: -1105, death: -1015 },

  // ==================== REINO UNIDO E CASA DE SAUL / DAVI ====================
  { name: 'Saul', gender: 'M', books: [9, 13], birth: -1080, death: -1010 },
  { name: 'Jonathan', gender: 'M', books: [9, 10], birth: -1050, death: -1010 },
  { name: 'Ish-bosheth', aliases: ['Ishbosheth', 'Esh-baal'], gender: 'M', books: [10], birth: -1050, death: -1008 },
  { name: 'Abner', gender: 'M', books: [9, 10], birth: -1070, death: -1008 },
  { name: 'Goliath', gender: 'M', books: [9], birth: null, death: -1025 },
  { name: 'Nabal', gender: 'M', books: [9], birth: null, death: -1013 },
  { name: 'Abigail', gender: 'F', books: [9, 10], birth: -1045, death: null },
  { name: 'David', gender: 'M', books: [9, 10, 11, 13], birth: -1040, death: -970, age: 70 },
  { name: 'Michal', gender: 'F', books: [9, 10], birth: -1042, death: null },
  { name: 'Uriah', gender: 'M', books: [10], birth: -1025, death: -991 },
  { name: 'Bathsheba', gender: 'F', books: [10, 11], birth: -1015, death: -945 },
  { name: 'Amnon', gender: 'M', books: [10], birth: -1009, death: -987 },
  { name: 'Absalom', gender: 'M', books: [10], birth: -1007, death: -979 },
  { name: 'Adonijah', gender: 'M', books: [10, 11], birth: -1005, death: -970 },
  { name: 'Joab', gender: 'M', books: [10, 11], birth: -1035, death: -970 },
  { name: 'Mephibosheth', gender: 'M', books: [10], birth: -1015, death: null },
  { name: 'Nathan', gender: 'M', books: [10, 11], birth: -1035, death: -960 },
  { name: 'Zadok', gender: 'M', books: [10, 11], birth: -1035, death: -960 },
  { name: 'Abiathar', gender: 'M', books: [9, 10, 11], birth: -1040, death: -965 },
  { name: 'Solomon', gender: 'M', books: [10, 11, 13, 14], birth: -990, death: -931 },
  { name: 'Hiram', gender: 'M', books: [10, 11, 14], birth: -1000, death: -936 },

  // ==================== REIS DE JUDÁ (20 MONARCAS) ====================
  { name: 'Rehoboam', gender: 'M', books: [11, 14], birth: -972, death: -913, age: 58 },
  { name: 'Abijah', aliases: ['Abijam'], gender: 'M', books: [11, 14], birth: -940, death: -910 },
  { name: 'Asa', gender: 'M', books: [11, 14], birth: -930, death: -869 },
  { name: 'Jehoshaphat', gender: 'M', books: [11, 12, 14], birth: -907, death: -848, age: 60 },
  { name: 'Jehoram', aliases: ['Joram'], gender: 'M', books: [12, 14], displayMatch: 'judah', birth: -885, death: -841, age: 40 },
  { name: 'Ahaziah', gender: 'M', books: [12, 14], displayMatch: 'judah', birth: -863, death: -841, age: 23 },
  { name: 'Athaliah', gender: 'F', books: [12, 14], birth: -885, death: -835 },
  { name: 'Joash', aliases: ['Jehoash'], gender: 'M', books: [12, 14], displayMatch: 'judah', birth: -842, death: -796, age: 47 },
  { name: 'Amaziah', gender: 'M', books: [12, 14], birth: -821, death: -767, age: 54 },
  { name: 'Uzziah', aliases: ['Azariah'], gender: 'M', books: [12, 14, 23], birth: -808, death: -740, age: 68 },
  { name: 'Jotham', gender: 'M', books: [12, 14], birth: -775, death: -731, age: 41 },
  { name: 'Ahaz', gender: 'M', books: [12, 14, 23], birth: -755, death: -715, age: 36 },
  { name: 'Hezekiah', gender: 'M', books: [12, 14, 23], birth: -741, death: -686, age: 54 },
  { name: 'Manasseh', gender: 'M', books: [12, 14], birth: -709, death: -642, age: 67 },
  { name: 'Amon', gender: 'M', books: [12, 14], birth: -664, death: -640, age: 24 },
  { name: 'Josiah', gender: 'M', books: [12, 14], birth: -648, death: -609, age: 39 },
  { name: 'Jehoahaz', gender: 'M', books: [12, 14], displayMatch: 'judah', birth: -632, death: -600 },
  { name: 'Jehoiakim', aliases: ['Eliakim'], gender: 'M', books: [12, 14, 24], birth: -634, death: -598, age: 36 },
  { name: 'Jehoiachin', aliases: ['Jeconiah', 'Coniah'], gender: 'M', books: [12, 14, 24], birth: -616, death: -560 },
  { name: 'Zedekiah', aliases: ['Mattaniah'], gender: 'M', books: [12, 14, 24], birth: -618, death: -580 },

  // ==================== REIS DE ISRAEL (19 MONARCAS) ====================
  { name: 'Jeroboam', gender: 'M', books: [11, 14], birth: -965, death: -909 },
  { name: 'Nadab', gender: 'M', books: [11], birth: -935, death: -908 },
  { name: 'Baasha', gender: 'M', books: [11, 14], birth: -940, death: -886 },
  { name: 'Elah', gender: 'M', books: [11], birth: -915, death: -885 },
  { name: 'Zimri', gender: 'M', books: [11], birth: -920, death: -885 },
  { name: 'Omri', gender: 'M', books: [11], birth: -925, death: -874 },
  { name: 'Ahab', gender: 'M', books: [11, 14], birth: -905, death: -853 },
  { name: 'Jezebel', gender: 'F', books: [11, 12], birth: -900, death: -841 },
  { name: 'Ahaziah', gender: 'M', books: [11, 12], displayMatch: 'israel', birth: -878, death: -852 },
  { name: 'Joram', aliases: ['Jehoram'], gender: 'M', books: [12], displayMatch: 'israel', birth: -875, death: -841 },
  { name: 'Jehu', gender: 'M', books: [12, 14], birth: -875, death: -814 },
  { name: 'Jehoahaz', gender: 'M', books: [12], displayMatch: 'israel', birth: -845, death: -798 },
  { name: 'Jehoash', aliases: ['Joash'], gender: 'M', books: [12], displayMatch: 'israel', birth: -825, death: -782 },
  { name: 'Jeroboam II', aliases: ['Jeroboam'], gender: 'M', books: [12], displayMatch: 'ii', birth: -815, death: -753 },
  { name: 'Zechariah', gender: 'M', books: [12], birth: -780, death: -752 },
  { name: 'Shallum', gender: 'M', books: [12], birth: -785, death: -752 },
  { name: 'Menahem', gender: 'M', books: [12], birth: -785, death: -742 },
  { name: 'Pekahiah', gender: 'M', books: [12], birth: -765, death: -740 },
  { name: 'Pekah', gender: 'M', books: [12, 23], birth: -775, death: -732 },
  { name: 'Hoshea', gender: 'M', books: [12], birth: -765, death: -722 },

  // ==================== PROFETAS, SACERDOTES E EXÍLIO/RETORNO ====================
  { name: 'Elijah', gender: 'M', books: [11, 12], birth: -905, death: -850 },
  { name: 'Elisha', gender: 'M', books: [11, 12], birth: -885, death: -797 },
  { name: 'Jehoiada', gender: 'M', books: [12, 14], birth: -935, death: -805, age: 130 },
  { name: 'Jonah', gender: 'M', books: [12, 32], birth: -805, death: -750 },
  { name: 'Amos', gender: 'M', books: [30], birth: -790, death: -740 },
  { name: 'Hosea', gender: 'M', books: [28], birth: -785, death: -715 },
  { name: 'Isaiah', gender: 'M', books: [12, 23], birth: -765, death: -681 },
  { name: 'Micah', gender: 'M', books: [33], birth: -760, death: -690 },
  { name: 'Nahum', gender: 'M', books: [34], birth: -680, death: -612 },
  { name: 'Zephaniah', gender: 'M', books: [36], birth: -660, death: -605 },
  { name: 'Habakkuk', gender: 'M', books: [35], birth: -640, death: -595 },
  { name: 'Jeremiah', gender: 'M', books: [24], birth: -650, death: -570 },
  { name: 'Baruch', gender: 'M', books: [24], birth: -630, death: -565 },
  { name: 'Gedaliah', gender: 'M', books: [12, 24], birth: -625, death: -586 },
  { name: 'Ezekiel', gender: 'M', books: [26], birth: -622, death: -570 },
  { name: 'Daniel', gender: 'M', books: [27], birth: -620, death: -535 },
  { name: 'Shadrach', aliases: ['Hananiah'], gender: 'M', books: [27], birth: -620, death: -545 },
  { name: 'Meshach', aliases: ['Mishael'], gender: 'M', books: [27], birth: -620, death: -545 },
  { name: 'Abednego', aliases: ['Azariah'], gender: 'M', books: [27], birth: -620, death: -545 },
  { name: 'Zerubbabel', gender: 'M', books: [15, 37], birth: -565, death: -510 },
  { name: 'Haggai', gender: 'M', books: [15, 37], birth: -580, death: -515 },
  { name: 'Zechariah', gender: 'M', books: [15, 38], birth: -545, death: -480 },
  { name: 'Ezra', gender: 'M', books: [15, 16], birth: -500, death: -430 },
  { name: 'Nehemiah', gender: 'M', books: [16], birth: -475, death: -410 },
  { name: 'Esther', aliases: ['Hadassah'], gender: 'F', books: [17], birth: -498, death: -440 },
  { name: 'Mordecai', gender: 'M', books: [17], birth: -520, death: -450 },
  { name: 'Haman', gender: 'M', books: [17], birth: null, death: -473 },
  { name: 'Malachi', gender: 'M', books: [39], birth: -470, death: -415 },

  // ==================== REIS E IMPERADORES ESTRANGEIROS (AT) ====================
  { name: 'Shishak', gender: 'M', books: [11, 14], birth: -985, death: -924 },
  { name: 'Ben-hadad', gender: 'M', books: [11, 12], birth: -910, death: -842 },
  { name: 'Hazael', gender: 'M', books: [11, 12], birth: -885, death: -801 },
  { name: 'Mesha', gender: 'M', books: [12], birth: -890, death: -830 },
  { name: 'Rezin', gender: 'M', books: [12, 23], birth: -775, death: -732 },
  { name: 'Tiglath-pileser', aliases: ['Pul', 'Tiglath-Pileser III'], gender: 'M', books: [12, 13, 14], birth: -785, death: -727 },
  { name: 'Shalmaneser', gender: 'M', books: [12], birth: -765, death: -722 },
  { name: 'Sargon', gender: 'M', books: [23], birth: -762, death: -705 },
  { name: 'Sennacherib', gender: 'M', books: [12, 14, 23], birth: -745, death: -681 },
  { name: 'Esarhaddon', gender: 'M', books: [12, 15, 23], birth: -713, death: -669 },
  { name: 'Merodach-baladan', aliases: ['Berodach-baladan'], gender: 'M', books: [12, 23], birth: -755, death: -700 },
  { name: 'Neco', aliases: ['Necho'], gender: 'M', books: [12, 14, 24], birth: -655, death: -595 },
  { name: 'Hophra', gender: 'M', books: [24], birth: -620, death: -570 },
  { name: 'Nebuchadnezzar', gender: 'M', books: [12, 24, 27], birth: -634, death: -562 },
  { name: 'Evil-merodach', gender: 'M', books: [12, 24], birth: -605, death: -560 },
  { name: 'Belshazzar', gender: 'M', books: [27], birth: -575, death: -539 },
  { name: 'Cyrus', gender: 'M', books: [14, 15, 23, 27], birth: -600, death: -530 },
  { name: 'Darius', gender: 'M', books: [15, 37, 38], birth: -550, death: -486 },
  { name: 'Ahasuerus', aliases: ['Xerxes'], gender: 'M', books: [17], birth: -518, death: -465 },
  { name: 'Artaxerxes', gender: 'M', books: [15, 16], birth: -483, death: -424 },

  // ==================== NOVO TESTAMENTO — FAMÍLIA DE JESUS & EVANGELHOS ====================
  { name: 'Jesus', gender: 'M', books: [40, 41, 42, 43], birth: -4, death: 30 },
  { name: 'Mary', gender: 'F', books: [40, 42], displayMatch: 'mother', birth: -20, death: 45 },
  { name: 'Joseph', gender: 'M', books: [40, 42], displayMatch: 'husband', birth: -30, death: 20 },
  { name: 'Zechariah', gender: 'M', books: [42], birth: -65, death: 5 },
  { name: 'Elizabeth', gender: 'F', books: [42], birth: -60, death: 5 },
  { name: 'John', gender: 'M', books: [40, 41, 42], displayMatch: 'baptist', birth: -5, death: 29 },
  { name: 'Mary Magdalene', aliases: ['Mary'], gender: 'F', books: [40, 41, 42, 43], displayMatch: 'magdalene', birth: -5, death: 60 },
  { name: 'Lazarus', gender: 'M', books: [43], birth: -5, death: 60 },
  { name: 'Martha', gender: 'F', books: [42, 43], birth: -8, death: 65 },
  { name: 'Nicodemus', gender: 'M', books: [43], birth: -25, death: 50 },
  { name: 'Joseph of Arimathea', aliases: ['Joseph'], gender: 'M', books: [40, 41, 42, 43], displayMatch: 'arimathea', birth: -25, death: 55 },

  // ==================== DINASTIA HERODIANA & AUTORIDADES ROMANAS/JUDAICAS ====================
  { name: 'Herod', gender: 'M', books: [40, 42], displayMatch: 'great', birth: -73, death: -4 },
  { name: 'Archelaus', gender: 'M', books: [40], birth: -23, death: 18 },
  { name: 'Herod Antipas', aliases: ['Herod'], gender: 'M', books: [40, 41, 42], displayMatch: 'antipas', birth: -20, death: 39 },
  { name: 'Philip', gender: 'M', books: [42], displayMatch: 'tetrarch', birth: -26, death: 34 },
  { name: 'Herodias', gender: 'F', books: [40, 41, 42], birth: -15, death: 39 },
  { name: 'Herod Agrippa', aliases: ['Herod'], gender: 'M', books: [44], displayMatch: 'agrippa', birth: -11, death: 44 },
  { name: 'Agrippa', aliases: ['Herod Agrippa II'], gender: 'M', books: [44], birth: 27, death: 92 },
  { name: 'Bernice', gender: 'F', books: [44], birth: 28, death: 81 },
  { name: 'Drusilla', gender: 'F', books: [44], birth: 38, death: 79 },
  { name: 'Caesar Augustus', aliases: ['Augustus'], gender: 'M', books: [42], birth: -63, death: 14 },
  { name: 'Tiberius', aliases: ['Tiberius Caesar'], gender: 'M', books: [42], birth: -42, death: 37 },
  { name: 'Claudius', gender: 'M', books: [44], birth: -10, death: 54 },
  { name: 'Quirinius', gender: 'M', books: [42], birth: -51, death: 21 },
  { name: 'Pilate', aliases: ['Pontius Pilate'], gender: 'M', books: [40, 41, 42, 43, 44], birth: -12, death: 39 },
  { name: 'Annas', gender: 'M', books: [42, 43, 44], birth: -22, death: 40 },
  { name: 'Caiaphas', gender: 'M', books: [40, 42, 43, 44], birth: -14, death: 46 },
  { name: 'Gamaliel', gender: 'M', books: [44], birth: -10, death: 52 },
  { name: 'Felix', gender: 'M', books: [44], birth: 5, death: 60 },
  { name: 'Festus', aliases: ['Porcius Festus'], gender: 'M', books: [44], birth: 10, death: 62 },
  { name: 'Gallio', gender: 'M', books: [44], birth: -5, death: 65 },

  // ==================== APÓSTOLOS E IGREJA PRIMITIVA ====================
  { name: 'Peter', aliases: ['Simon Peter', 'Cephas'], gender: 'M', books: [40, 41, 42, 43, 44, 60], birth: -1, death: 64 },
  { name: 'Andrew', gender: 'M', books: [40, 41, 42, 43, 44], birth: 5, death: 60 },
  { name: 'James', gender: 'M', books: [40, 41, 42, 44], displayMatch: 'zebedee', birth: 3, death: 44 },
  { name: 'John', gender: 'M', books: [40, 41, 42, 43, 44, 66], displayMatch: 'apostle', birth: 6, death: 98 },
  { name: 'Philip', gender: 'M', books: [40, 41, 42, 43], displayMatch: 'apostle', birth: 5, death: 80 },
  { name: 'Bartholomew', aliases: ['Nathanael'], gender: 'M', books: [40, 41, 42, 44], birth: 5, death: 70 },
  { name: 'Thomas', gender: 'M', books: [40, 41, 42, 43, 44], birth: 5, death: 72 },
  { name: 'Matthew', aliases: ['Levi'], gender: 'M', books: [40, 41, 42, 44], birth: 1, death: 70 },
  { name: 'James', gender: 'M', books: [40, 41, 42, 44], displayMatch: 'alphaeus', birth: 5, death: 62 },
  { name: 'Judas Iscariot', aliases: ['Judas'], gender: 'M', books: [40, 41, 42, 43], displayMatch: 'iscariot', birth: 1, death: 30 },
  { name: 'Matthias', gender: 'M', books: [44], birth: 1, death: 80 },
  { name: 'James', gender: 'M', books: [44, 48, 59], displayMatch: 'brother', birth: 1, death: 62 },
  { name: 'Stephen', gender: 'M', books: [44], birth: 5, death: 34 },
  { name: 'Paul', aliases: ['Saul'], gender: 'M', books: [44, 45, 46, 48], birth: 5, death: 67 },
  { name: 'Barnabas', gender: 'M', books: [44, 46, 48], birth: 1, death: 61 },
  { name: 'Silas', aliases: ['Silvanus'], gender: 'M', books: [44, 52, 60], birth: 10, death: 65 },
  { name: 'Timothy', gender: 'M', books: [44, 54, 55], birth: 17, death: 97 },
  { name: 'Titus', gender: 'M', books: [47, 48, 56], birth: 15, death: 94 },
  { name: 'Luke', gender: 'M', books: [51, 55, 57], birth: 10, death: 84 },
  { name: 'Mark', aliases: ['John Mark'], gender: 'M', books: [44, 51, 55, 60], birth: 12, death: 68 },
  { name: 'Apollos', gender: 'M', books: [44, 46], birth: 15, death: 80 },
  { name: 'Aquila', gender: 'M', books: [44, 45, 46], birth: 10, death: 70 },
  { name: 'Priscilla', aliases: ['Prisca'], gender: 'F', books: [44, 45, 46], birth: 12, death: 70 },
  { name: 'Philemon', gender: 'M', books: [57], birth: 15, death: 70 },
  { name: 'Onesimus', gender: 'M', books: [51, 57], birth: 30, death: 90 }
];

function normText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function computeTraditionalAge(birthYear, deathYear) {
  if (birthYear === null || deathYear === null) return null;
  if (!Number.isFinite(birthYear) || !Number.isFinite(deathYear)) return null;
  if (deathYear < birthYear) return null;
  return (birthYear < 0 && deathYear > 0) ? (deathYear - birthYear - 1) : (deathYear - birthYear);
}

function addTraditionalYears(year, delta) {
  const y = Math.trunc(Number(year));
  const d = Math.trunc(Number(delta));
  if (!Number.isFinite(y) || !Number.isFinite(d)) return null;
  let out = y + d;
  if (y < 0 && out >= 0) out += 1;
  else if (y > 0 && out <= 0) out -= 1;
  return out === 0 ? (d >= 0 ? 1 : -1) : out;
}

function getMaxLifespanForEra(refYear) {
  if (refYear === null || !Number.isFinite(refYear)) return MAX_POST_EXODUS_AGE;
  if (refYear <= -2348) return MAX_ANTEDILUVIAN_AGE;
  if (refYear <= -1550) return MAX_PATRIARCH_AGE;
  return MAX_POST_EXODUS_AGE;
}

function isReasonableLifespan(birthYear, deathYear) {
  if (birthYear === null || deathYear === null) return true;
  const age = computeTraditionalAge(birthYear, deathYear);
  if (age === null || age < 0) return false;
  const maxAge = getMaxLifespanForEra(birthYear);
  return age <= maxAge;
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseEventYear(rawVal, usesAstronomicalZero) {
  if (rawVal === null || rawVal === undefined || rawVal === '') return null;
  let y = null;
  if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
    y = Math.trunc(rawVal);
  } else {
    const s = String(rawVal).trim();
    const bcM = /^(\d{1,4})\s*(?:BC|B\.C\.|BCE)$/i.exec(s);
    const adM = /^(\d{1,4})\s*(?:AD|A\.D\.|CE)$/i.exec(s);
    const isoM = /^(-?\d{1,4})(?:-\d{2}-\d{2})?$/.exec(s);
    if (bcM) y = -Number(bcM[1]);
    else if (adM) y = Number(adM[1]);
    else if (isoM) y = Math.trunc(Number(isoM[1]));
  }
  if (y === null || !Number.isFinite(y)) return null;
  if (usesAstronomicalZero) return y <= 0 ? y - 1 : y;
  return y === 0 ? -1 : y;
}

/**
 * Extrai anos explícitos de nascimento/morte a partir de events.json
 * somente quando o título do evento nomeia claramente o personagem como sujeito.
 */
function extractExplicitEventYears({
  rawEvents = [],
  personRecords = [],
  resolvePersonIdx = () => -1,
  usesAstronomicalZero = false,
  unwrapRecord = (x) => x,
  asStringArray = () => []
}) {
  const birthByIdx = new Map();
  const deathByIdx = new Map();
  if (!Array.isArray(rawEvents) || !rawEvents.length) {
    return { birthByIdx, deathByIdx };
  }

  for (const rawEv of rawEvents) {
    const ev = unwrapRecord(rawEv);
    if (!ev) continue;
    const title = String(ev.title || ev.name || '').trim();
    if (!title) continue;

    const year = parseEventYear(ev.startDate ?? ev.year ?? ev.yearNum, usesAstronomicalZero);
    if (year === null) continue;

    const lowTitle = title.toLowerCase();
    const isBirthTitle = /\b(?:birth\s+of|is\s+born|was\s+born|born\b)/i.test(lowTitle);
    const isDeathTitle = /\b(?:death\s+of|dies\b|died\b|killed\b|slain\b|executed\b|execution\s+of|beheading\s+of|stoning\s+of|martyrdom\s+of|suicide\s+of|crucifixion\s+of|burial\s+of)/i.test(lowTitle);
    if (!isBirthTitle && !isDeathTitle) continue;

    const pTokens = [
      ...asStringArray(ev.participants),
      ...asStringArray(ev.people)
    ];

    for (const tok of pTokens) {
      const pIdx = resolvePersonIdx(tok);
      if (pIdx < 0 || pIdx >= personRecords.length) continue;
      const pName = String(personRecords[pIdx].name || '').trim();
      if (pName.length < 3) continue;

      const nameRe = new RegExp(`\\b${escapeRegExp(pName)}\\b`, 'i');
      if (!nameRe.test(title)) continue;

      if (isBirthTitle) {
        const birthPattern = new RegExp(
          `(?:birth\\s+of\\s+${escapeRegExp(pName)}\\b|\\b${escapeRegExp(pName)}\\s+(?:is|was)?\\s*born\\b)`,
          'i'
        );
        if (birthPattern.test(title) && !birthByIdx.has(pIdx)) {
          birthByIdx.set(pIdx, year);
        }
      }

      if (isDeathTitle) {
        const deathPattern = new RegExp(
          `(?:(?:death|execution|beheading|stoning|martyrdom|suicide|crucifixion|burial)\\s+of\\s+(?:king\\s+|queen\\s+)?${escapeRegExp(pName)}\\b|\\b${escapeRegExp(pName)}\\s+(?:dies|died|is\\s+killed|was\\s+killed|killed|is\\s+slain|commits\\s+suicide|is\\s+beheaded|is\\s+stoned|is\\s+executed)\\b)`,
          'i'
        );
        if (deathPattern.test(title) && !deathByIdx.has(pIdx)) {
          deathByIdx.set(pIdx, year);
        }
      }
    }
  }

  return { birthByIdx, deathByIdx };
}

function findBestCatalogMatch(entry, personRecords, metaList, usedIndices) {
  const targetNames = new Set([normText(entry.name), ...(entry.aliases || []).map(normText)].filter(Boolean));
  const targetBooks = Array.isArray(entry.books) && entry.books.length ? new Set(entry.books) : null;
  const displayNeedle = entry.displayMatch ? normText(entry.displayMatch) : '';

  let bestIdx = -1;
  let bestScore = -1;

  for (let i = 0; i < personRecords.length; i++) {
    if (usedIndices.has(i)) continue;
    const meta = metaList[i];
    if (!meta || meta.nonMortal || !meta.isProperName) continue;
    if (entry.gender && meta.gender && meta.gender !== entry.gender) continue;

    const exactName = targetNames.has(meta.normBaseName) || targetNames.has(meta.normDisplayBase);
    if (!exactName) continue;

    let bookHits = 0;
    if (targetBooks) {
      for (const b of targetBooks) {
        if (meta.bookSet.has(b)) bookHits++;
      }
      if (bookHits === 0) continue;
    }

    let displayHit = 0;
    if (displayNeedle) {
      if (meta.normMetaHay.includes(displayNeedle)) {
        displayHit = 1;
      } else if (entry.requireDisplay) {
        continue;
      }
    }

    const score =
      (displayHit * 5000) +
      (bookHits * 600) +
      (meta.normBaseName === normText(entry.name) ? 200 : 0) +
      Math.min(meta.totalMentions, 500);

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/**
 * Aplica datas suplementares (eventos explícitos + catálogo curado) diretamente sobre
 * o array `peopleCompact` sem sobrescrever datas válidas vindas do Theographic.
 */
export function applySupplementalLifeDates({
  peopleCompact = [],
  personRecords = [],
  personVerses = [],
  rawEvents = [],
  resolvePersonIdx = () => -1,
  usesAstronomicalZero = false,
  unwrapRecord = (x) => x,
  asStringArray = () => [],
  isNonMortalName = () => false
}) {
  const beforeDated = peopleCompact.filter((t) => Array.isArray(t) && (t[2] !== null || t[3] !== null)).length;

  const metaList = peopleCompact.map((tuple, i) => {
    const rec = personRecords[i] || {};
    const baseName = String(tuple[0] || '');
    const displayTitle = String(tuple[10] || '');
    const alsoCalled = String(tuple[11] || '');
    const surname = String(tuple[14] || '');
    const bookSet = new Set();
    for (const ref of (personVerses[i] || [])) {
      if (Array.isArray(ref) && ref[0] > 0) bookSet.add(ref[0]);
    }
    const cleanDisplayBase = displayTitle.replace(/\s*\([^)]*\)\s*$/, '').replace(/,.*$/, '').trim();
    return {
      nonMortal: isNonMortalName(baseName),
      isProperName: Boolean(tuple[15]),
      gender: String(tuple[1] || ''),
      totalMentions: Number(tuple[9]) || 0,
      normBaseName: normText(baseName),
      normDisplayBase: normText(cleanDisplayBase),
      normMetaHay: normText(`${baseName} ${displayTitle} ${surname} ${alsoCalled} ${rec.description || ''}`),
      bookSet
    };
  });

  // 1. Eventos explícitos de nascimento/morte do próprio Theographic
  const { birthByIdx, deathByIdx } = extractExplicitEventYears({
    rawEvents,
    personRecords,
    resolvePersonIdx,
    usesAstronomicalZero,
    unwrapRecord,
    asStringArray
  });

  let addedFromEvents = 0;
  for (let i = 0; i < peopleCompact.length; i++) {
    const tuple = peopleCompact[i];
    const meta = metaList[i];
    if (!tuple || !meta || meta.nonMortal) continue;

    let b = tuple[2];
    let d = tuple[3];
    let changed = false;

    if (b === null && birthByIdx.has(i)) {
      const candB = birthByIdx.get(i);
      if (isReasonableLifespan(candB, d)) {
        b = candB;
        changed = true;
      }
    }
    if (d === null && deathByIdx.has(i)) {
      const candD = deathByIdx.get(i);
      if (isReasonableLifespan(b, candD)) {
        d = candD;
        changed = true;
      }
    }

    if (changed) {
      tuple[2] = b;
      tuple[3] = d;
      addedFromEvents++;
    }
  }

  // 2. Catálogo cronológico bíblico-histórico curado e desambiguado
  const usedIndices = new Set();
  let enrichedFromCatalog = 0;

  for (const entry of SUPPLEMENTAL_LIFE_DATES) {
    const idx = findBestCatalogMatch(entry, personRecords, metaList, usedIndices);
    if (idx < 0) continue;
    usedIndices.add(idx);

    const tuple = peopleCompact[idx];
    let b = tuple[2];
    let d = tuple[3];
    const hadBefore = b !== null || d !== null;

    if (b === null && d === null) {
      b = entry.birth !== undefined ? entry.birth : null;
      d = entry.death !== undefined ? entry.death : null;
    } else if (b !== null && d === null) {
      if (Number.isFinite(entry.age) && entry.age > 0) {
        const calcD = addTraditionalYears(b, entry.age);
        if (isReasonableLifespan(b, calcD)) d = calcD;
      } else if (entry.death !== null && entry.death !== undefined && isReasonableLifespan(b, entry.death)) {
        d = entry.death;
      }
    } else if (b === null && d !== null) {
      if (Number.isFinite(entry.age) && entry.age > 0) {
        const calcB = addTraditionalYears(d, -entry.age);
        if (isReasonableLifespan(calcB, d)) b = calcB;
      } else if (entry.birth !== null && entry.birth !== undefined && isReasonableLifespan(entry.birth, d)) {
        b = entry.birth;
      }
    }

    if (b !== null && d !== null && !isReasonableLifespan(b, d)) {
      // Preserva o valor original que já existia se a combinação ficar inconsistente
      b = tuple[2];
      d = tuple[3];
    }

    if (b !== tuple[2] || d !== tuple[3]) {
      tuple[2] = b;
      tuple[3] = d;
      if (!hadBefore) enrichedFromCatalog++;
    }
  }

  const afterDated = peopleCompact.filter((t) => Array.isArray(t) && (t[2] !== null || t[3] !== null)).length;
  const withBoth = peopleCompact.filter((t) => Array.isArray(t) && t[2] !== null && t[3] !== null).length;

  return {
    beforeDated,
    afterDated,
    withBoth,
    addedFromEvents,
    enrichedFromCatalog
  };
}

// FIM theographic-people-dates.mjs
