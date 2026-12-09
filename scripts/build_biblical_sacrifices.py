#!/usr/bin/env python3
"""
Compilador independente do banco SQLite `biblical_sacrifices.db` (v2 — Sistema Sacrificial Bíblico + Mishná Sefaria aberta).
Princípios de rigor acadêmico e isolamento:
- Separa explicitamente:
  1. Prescrições Legais do Texto Bíblico (`prescribed_rules` — Êx, Lv, Nm, Dt, Ez)
  2. Relatos Históricos Narrados, Profecia e Cumprimento NT (`historical_records`)
  3. Tradição Judaica Posterior / Mishná (`jewish_tradition` — Sefaria v3 `?version=all`, somente versões abertas)
  4. Zooarqueologia do Levante e Paralelos do Antigo Oriente Próximo (`archaeology_ane`)
- Não duplica léxicos/corpora já presentes em `macula_bible.db`, `stepbible_data.db` ou `etcbc_bhsa.db`;
  fornece chaves canônicas (livro, capítulo, versículo, lema hebraico, Strong e grego LXX/NT) para
  cruzamento direto no aplicativo.
"""

import argparse
import csv
import datetime
import html
import io
import json
import re
import sqlite3
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

USX_TO_BOOK = {
    "GEN": 1, "EXO": 2, "LEV": 3, "NUM": 4, "DEU": 5,
    "JOS": 6, "JDG": 7, "RUT": 8, "1SA": 9, "2SA": 10,
    "1KI": 11, "2KI": 12, "1CH": 13, "2CH": 14, "EZR": 15,
    "NEH": 16, "EST": 17, "JOB": 18, "PSA": 19, "PRO": 20,
    "ECC": 21, "SNG": 22, "ISA": 23, "JER": 24, "LAM": 25,
    "EZK": 26, "DAN": 27, "HOS": 28, "JOL": 29, "AMO": 30,
    "OBA": 31, "JON": 32, "MIC": 33, "NAM": 34, "HAB": 35,
    "ZEP": 36, "HAG": 37, "ZEC": 38, "MAL": 39,
    "MAT": 40, "MRK": 41, "LUK": 42, "JHN": 43, "ACT": 44,
    "ROM": 45, "1CO": 46, "2CO": 47, "GAL": 48, "EPH": 49,
    "PHP": 50, "COL": 51, "1TH": 52, "2TH": 53, "1TI": 54,
    "2TI": 55, "TIT": 56, "PHM": 57, "HEB": 58, "JAS": 59,
    "1PE": 60, "2PE": 61, "1JN": 62, "2JN": 63, "3JN": 64,
    "JUD": 65, "REV": 66,
}

OSIS_TO_BOOK = {
    "gen": 1, "exod": 2, "lev": 3, "num": 4, "deut": 5,
    "josh": 6, "judg": 7, "ruth": 8, "1sam": 9, "2sam": 10,
    "1kgs": 11, "2kgs": 12, "1chr": 13, "2chr": 14, "ezra": 15,
    "neh": 16, "esth": 17, "job": 18, "ps": 19, "prov": 20,
    "eccl": 21, "song": 22, "isa": 23, "jer": 24, "lam": 25,
    "ezek": 26, "dan": 27, "hos": 28, "joel": 29, "amos": 30,
    "obad": 31, "jonah": 32, "mic": 33, "nah": 34, "hab": 35,
    "zeph": 36, "hag": 37, "zech": 38, "mal": 39,
    "matt": 40, "mark": 41, "luke": 42, "john": 43, "acts": 44,
    "rom": 45, "1cor": 46, "2cor": 47, "gal": 48, "eph": 49,
    "phil": 50, "col": 51, "1thess": 52, "2thess": 53, "1tim": 54,
    "2tim": 55, "titus": 56, "phlm": 57, "heb": 58, "jas": 59,
    "1pet": 60, "2pet": 61, "1john": 62, "2john": 63, "3john": 64,
    "jude": 65, "rev": 66,
}

BOOK_PT = {
    1: "Gênesis", 2: "Êxodo", 3: "Levítico", 4: "Números", 5: "Deuteronômio",
    6: "Josué", 7: "Juízes", 8: "Rute", 9: "1 Samuel", 10: "2 Samuel",
    11: "1 Reis", 12: "2 Reis", 13: "1 Crônicas", 14: "2 Crônicas", 15: "Esdras",
    16: "Neemias", 17: "Ester", 18: "Jó", 19: "Salmos", 20: "Provérbios",
    21: "Eclesiastes", 22: "Cânticos", 23: "Isaías", 24: "Jeremias", 25: "Lamentações",
    26: "Ezequiel", 27: "Daniel", 28: "Oséias", 29: "Joel", 30: "Amós",
    31: "Obadias", 32: "Jonas", 33: "Miquéias", 34: "Naum", 35: "Habacuque",
    36: "Sofonias", 37: "Ageu", 38: "Zacarias", 39: "Malaquias",
    40: "Mateus", 41: "Marcos", 42: "Lucas", 43: "João", 44: "Atos",
    45: "Romanos", 46: "1 Coríntios", 47: "2 Coríntios", 48: "Gálatas", 49: "Efésios",
    50: "Filipenses", 51: "Colossenses", 52: "1 Tessalonicenses", 53: "2 Tessalonicenses",
    54: "1 Timóteo", 55: "2 Timóteo", 56: "Tito", 57: "Filemom", 58: "Hebreus",
    59: "Tiago", 60: "1 Pedro", 61: "2 Pedro", 62: "1 João", 63: "2 João",
    64: "3 João", 65: "Judas", 66: "Apocalipse",
}

SOURCES_SEED = [
    ("biblical_canon", "Texto Bíblico Canônico (WLC / SBLGNT / N1904)", "Tradição Bíblica Primária", "https://github.com/Clear-Bible/macula-hebrew", "CC BY 4.0 / Domínio Público", "primary_text", "Prescrições legais (Êx–Dt, Ez) e relatos históricos narrados."),
    ("stepbible", "STEPBible-Data (TAHOT / TAGNT / TBESH)", "Tyndale House, Cambridge", "https://github.com/STEPBible/STEPBible-Data", "CC BY 4.0", "lexical_anchor", "Chave lexical hebraica e grega (Strong estendido) para cruzamento."),
    ("ubs_sdbh", "UBS Dictionary of Biblical Hebrew (SDBH)", "United Bible Societies", "https://translation.bible/tools-resources/ubs-dictionary-of-biblical-hebrew", "CC BY-SA 4.0", "semantic_domain", "Domínio semântico 'Sacrifice' e classificação lexical do AT."),
    ("bible_data", "BibleData (Commandments, Events & Nave's Topical)", "Brady Stephenson", "https://github.com/bradystephenson/bible-data", "CC BY 4.0", "structured_index", "613 mandamentos, cronologia de eventos e índice temático de Nave."),
    ("openbible_tsk", "OpenBible.info Cross-References (TSK)", "OpenBible.info", "https://www.openbible.info/labs/cross-references/", "CC BY 4.0", "cross_references", "Referências cruzadas intertextuais entre o sistema sacrificial do AT e o NT."),
    ("sefaria_mishnah", "Mishná (Seder Kodashim & Seder Moed — edições abertas)", "Sefaria Open Library", "https://www.sefaria.org", "Public Domain / CC BY / CC BY-SA", "jewish_tradition", "Camada interpretativa judaica posterior (Zevachim, Menachot, Tamid, Yomá, Keritot, Shekalim, Pesachim)."),
    ("zooarchaeology_lev", "Zooarqueologia do Sul do Levante & Religião Israelita", "Open Context / ETANA / Greer (MDPI Religions 2019)", "https://doi.org/10.3390/rel10040254", "CC BY 4.0", "archaeology", "Evidências faunísticas em Tel Dan, Arad, Hazor, Siló, Monte Ebal, Nahal Tillah e Gezer."),
    ("oracc_ane", "Corpora Cuneiformes e Ugaríticos do Antigo Oriente Próximo", "ORACC / CDLI (Univ. of Pennsylvania)", "https://oracc.museum.upenn.edu", "CC BY-SA 3.0", "ane_comparative", "Paralelos cultuais e listas sacrificiais de Ugarit e da Mesopotâmia."),
]

SACRIFICE_TYPES_SEED = [
    ("olah", "Holocausto (Oferta Queimada)", "עֹלָה", "olah", "H5930", "ὁλοκαύτωμα", "ὁλοκαύτωμα", "major_5", "ambos",
     "Dedicação total a Deus, expiação geral e adoração; o animal era inteiramente consumido pelo fogo no altar.",
     "Aspersão do sangue ao redor do altar de bronze (Lv 1:5, 11).",
     "Totalmente queimado sobre o altar (exceto a pele, que cabia ao sacerdote — Lv 7:8).",
     "Oferta ascendente ('o que sobe em fumaça'): símbolo de entrega irrestrita, presente no culto diário (Tamid), festas e votos."),
    ("minchah", "Oferta de Manjares / Cereais", "מִנְחָה", "minchah", "H4503", "θυσία / δῶρον", "προσφορά / δῶρον", "major_5", "ambos",
     "Reconhecimento da soberania de Deus como provedor da terra e do trabalho humano; acompanhamento obrigatório dos holocaustos e ofertas pacíficas.",
     "Sem sangue (oferta vegetal de flor de farinha, azeite e incenso; proibidos fermento e mel no altar — Lv 2:11).",
     "Um punhado memorial (azkarah) com todo o incenso era queimado no altar; o restante pertencia aos sacerdotes (Lv 2:2-3).",
     "Podia ser oferecida crua, assada no forno, na assadeira ou frigideira, e servia também como alternativa para os extremamente pobres na oferta pelo pecado (Lv 5:11)."),
    ("shelamim", "Sacrifício Pacífico / de Comunhão", "זֶבַח שְׁלָמִים", "zevach shelamim", "H8002", "θυσία σωτηρίου", "θυσία", "major_5", "voluntario",
     "Comunhão, paz e refeição sagrada diante de Deus; subdivide-se em ação de graças (todah), cumprimento de voto (neder) e oferta voluntária (nedavah).",
     "Aspersão do sangue ao redor do altar (Lv 3:2, 8, 13).",
     "Toda a gordura interna, rins e lóbulo do fígado eram queimados no altar; peito movido e coxa direita iam para os sacerdotes; o restante era comido pelo ofertante e sua família em estado de pureza (Lv 7:15-34).",
     "Único sacrifício em que o ofertante leigo participava da refeição sagrada (1 dia na ação de graças; até 2 dias no voto ou oferta voluntária)."),
    ("chatat", "Oferta pelo Pecado / Purificação", "חַטָּאת", "chatat", "H2403", "περὶ ἁμαρτίας", "περὶ ἁμαρτίας", "major_5", "obrigatorio",
     "Expiação de pecados involuntários (shegagah) e purificação ritual de impurezas graves (parto, lepra, fluxos, contato com cadáver).",
     "Rito escalonado: nos pecados do sumo sacerdote ou da congregação, o sangue era aspergido 7 vezes diante do véu e posto nos chifres do altar de incenso (Lv 4:6-7, 17-18); nos casos individuais, nos chifres do altar de bronze.",
     "A gordura era queimada no altar. Quando o sangue entrava no Lugar Santo, a carcaça era queimada fora do arraial (Lv 4:11-12, 21); quando ficava no pátio, a carne era comida pelos sacerdotes no lugar santo (Lv 6:26).",
     "Apresenta gradação econômica explícita em Lv 5:7-13 para proteger os pobres (cordeira/cabra → duas rolas/pombinhos → flor de farinha)."),
    ("asham", "Oferta pela Culpa / Reparação", "אָשָׁם", "asham", "H0817", "πλημμέλεια", "πλημμέλεια", "major_5", "obrigatorio",
     "Reparação de profanação de coisas sagradas, fraude contra o próximo, juramento falso ou purificação de leproso e nazireu contaminado.",
     "Aspersão do sangue ao redor do altar (Lv 7:2); na purificação do leproso, aplicação na orelha, polegar e hálux direitos (Lv 14:14).",
     "Gordura queimada no altar; carne consumida exclusivamente pelos sacerdotes homens no átrio santo (Lv 7:5-6). Exige restituição integral acrescida de 20% (um quinto) ao lesado (Lv 5:16; 6:5).",
     "Une expiação vertical diante de Deus e justiça restitutiva horizontal diante da vítima prejudicada."),
    ("zevach", "Sacrifício de Matança / Imolação", "זֶבַח", "zevach", "H2077", "θυσία", "θυσία", "general", "ambos",
     "Termo genérico para sacrifício cruento acompanhado de refeição ritual, aliança ou festa anual.",
     "Derramamento e aspersão do sangue junto ao altar (Êx 24:6; Dt 12:27).",
     "Porções gordurosas queimadas; carne partilhada em refeição cúltica ou sacerdotal.",
     "Frequentemente contrastado pelos profetas com a obediência e a misericórdia quando praticado sem justiça social (1Sm 15:22; Os 6:6)."),
    ("qorban", "Oferta / Aproximação (Termo Guarda-Chuva)", "קָרְבָּן", "qorban", "H7133", "δῶρον", "κορβᾶν / δῶρον", "general", "ambos",
     "Designação abrangente para qualquer dádiva consagrada e aproximada a Deus, seja cruenta ou incruenta.",
     "Conforme o subtipo específico (holocausto, manjares, pacífica, pecado ou culpa).",
     "Conforme a lei específica de cada categoria em Levítico 1–7.",
     "Derivado da raiz q-r-b ('aproximar-se'); transliterado no NT em Marcos 7:11."),
    ("tamid", "Holocausto Contínuo (Diário)", "עֹלַת הַתָּמִיד", "olat hatamid", "H8548", "ὁλοκαύτωμα διὰ παντός", "θυσία διὰ παντός", "ritual", "obrigatorio",
     "Manter a adoração e a expiação nacional ininterruptas manhã e tarde todos os dias do ano.",
     "Sangue dos dois cordeiros aspergido ao redor do altar (Êx 29:38-42; Nm 28:3-8).",
     "Totalmente queimado sobre a lenha do altar, acompanhado de oferta de manjares e libação de vinho.",
     "Constitui a base fixa do calendário sacrificial (708 cordeiros em um ano lunar comum de 354 dias), jamais suspensa nas festas."),
    ("pesach", "Sacrifício Pascal (Páscoa)", "זֶבַח פֶּסַח", "zevach pesach", "H6453", "πάσχα", "πάσχα", "ritual", "obrigatorio",
     "Memorial histórico da libertação do Egito e preservação dos primogênitos sob o sangue do cordeiro.",
     "No Egito, aplicado nas ombreiras e verga da porta (Êx 12:7); no santuário centralizado, aspergido pelos sacerdotes no altar (2Cr 30:16; 35:11).",
     "Assado inteiro ao fogo (sem quebrar nenhum osso) e comido naquela mesma noite pela família com pães asmos e ervas amargas (Êx 12:8-11).",
     "Tipologia central no Novo Testamento aplicada diretamente a Cristo como 'nosso Cordeiro Pascal' (1Co 5:7; Jo 19:36)."),
    ("nesekh", "Libação / Oferta de Bebida", "נֶסֶךְ", "nesekh", "H5262", "σπονδή", "σπένδομαι", "ritual", "obrigatorio",
     "Complemento líquido de vinho derramado junto ao altar nos holocaustos e ofertas pacíficas (Nm 15:5-10; 28:7).",
     "Oferta incruenta de vinho puro (shekhar / yayin).",
     "Derramado no lugar santo diante do Senhor (Nm 28:7).",
     "A medida variava conforme o animal: 1/4 de him para cordeiro, 1/3 para carneiro e 1/2 para novilho (Nm 15:5-10)."),
    ("tenufah", "Oferta Movida (Agitação Ritual)", "תְּנוּפָה", "tenufah", "H8573", "ἀφαίρεμα / ἐπίθεμα", "—", "ritual", "obrigatorio",
     "Gesto ritual de apresentação horizontal diante do Senhor e transferência da porção para o sustento sacerdotal.",
     "Acompanha ofertas pacíficas, consagração sacerdotal e o feixe das primícias (Lv 7:30; 23:11).",
     "Porção entregue aos sacerdotes após ser movida perante o altar.",
     "Empregado no peito da oferta pacífica, nos pães de Pentecostes e na oferta do nazireu."),
    ("terumah", "Oferta Alçada / Elevada", "תְּרוּמָה", "terumah", "H8641", "ἀπαρχή / ἀφαίρεμα", "—", "ritual", "obrigatorio",
     "Separação e elevação da porção sagrada pertencente ao Senhor e aos sacerdotes (ex.: coxa direita da oferta pacífica — Lv 7:32-34).",
     "Conforme a oferta principal associada.",
     "Destinada ao sacerdote oficiante e sua família.",
     "Expressa a separação do melhor para o serviço do santuário."),
    ("parah_adumah", "Rito da Novilha Vermelha", "פָּרָה אֲדֻמָּה", "parah adumah", "H6510", "δάμαλις πυρρά", "δάμαλις", "special", "obrigatorio",
     "Produzir a cinza da água da purificação para remover a contaminação por contato com cadáver humano (Nm 19:1-22).",
     "Imolada fora do arraial; o sacerdote aspergia seu sangue 7 vezes na direção da frente da Tenda da Congregação (Nm 19:3-4).",
     "Queimada inteira fora do arraial (couro, carne, sangue e esterco) junto com pau de cedro, hissopo e carmesim; suas cinzas eram guardadas para preparar a água purificadora.",
     "Rito singular: purifica o impuro, mas torna ritualmente impuro até a tarde quem a queima ou asperge a água (Hb 9:13)."),
    ("azazel", "Rito do Dia da Expiação (Dois Bodes)", "שְׂעִיר הָעִזִּים / עֲזָאזֵל", "seir / azazel", "H5799", "ἀποπομπαῖος", "—", "special", "obrigatorio",
     "Purificação anual do Santuário, do sacerdócio e de todo o Israel de todos os seus pecados (Lv 16:1-34).",
     "O sangue do novilho (pelo sacerdócio) e do bode sorteado 'para o Senhor' era levado ao Santo dos Santos e aspergido sobre o propiciatório e diante dele (Lv 16:14-16).",
     "As carcaças do novilho e do bode do Senhor eram queimadas fora do arraial; sobre a cabeça do bode vivo ('para Azazel') o sumo sacerdote confessava os pecados de Israel e o enviava ao deserto (Lv 16:21-22, 27).",
     "Ponto culminante do calendário cúltico de Israel (10º dia do 7º mês — Tishri), base da cristologia sacerdotal de Hebreus 9."),
    ("qetoret", "Oferta de Incenso Aromático", "קְטֹרֶת", "qetoret", "H7004", "θυμίαμα", "θυμίαμα", "ritual", "obrigatorio",
     "Símbolo da oração e da presença aceitável diante de Deus, queimado manhã e tarde no altar de ouro dentro do Lugar Santo (Êx 30:1-9).",
     "Oferta incruenta composta por estoraque, ônica, gálbano e incenso puro em partes iguais (Êx 30:34-36).",
     "Queimado exclusivamente pelos sacerdotes sobre brasas do altar de holocaustos (Lc 1:9-11).",
     "Proibido qualquer uso profano ou receita paralela fora do santuário (Êx 30:37-38)."),
]

ELEMENTS_SEED = [
    ("bull", "animal", "Novilho / Touro Jovem", "פַּר", "H6499", "macho", "jovem (sem defeito)", "Sem defeito físico (Lv 22:19-25)", "Animal sacrificial de maior valor; exigido para pecados do sumo sacerdote, da congregação, consagração e grandes festas."),
    ("ram", "animal", "Carneiro", "אַיִל", "H0352", "macho", "adulto (sem defeito)", "Sem defeito físico", "Exigido na oferta pela culpa (asham), na consagração sacerdotal, no Dia da Expiação e nas ofertas adicionais das festas."),
    ("lamb_male", "animal", "Cordeiro", "כֶּבֶשׂ", "H3532", "macho", "1 ano (ben-shanah)", "Sem defeito físico (Êx 12:5)", "Animal mais frequente do culto israelita: base do Tamid diário, da Páscoa, do sábado, das luas novas e das festas."),
    ("lamb_female", "animal", "Cordeira / Ovelha Jovem", "כִּבְשָׂה", "H3535", "fêmea", "1 ano", "Sem defeito físico", "Prescrita para oferta pelo pecado de pessoa comum (Lv 4:32) e na conclusão do voto de nazireu (Nm 6:14)."),
    ("goat_male", "animal", "Bode / Cabrito Macho", "שָׂעִיר", "H8163", "macho", "jovem/adulto", "Sem defeito físico", "Exigido como oferta pelo pecado para um príncipe/líder (Lv 4:23), nas luas novas, em todas as festas anuais e no Dia da Expiação."),
    ("goat_female", "animal", "Cabra", "עֵז", "H5795", "fêmea", "1 ano", "Sem defeito físico", "Prescrita para oferta pelo pecado de pessoa comum (Lv 4:28) e para purificação de pecado involuntário em Nm 15:27."),
    ("heifer_red", "animal", "Novilha Vermelha", "פָּרָה אֲדֻמָּה", "H6510", "fêmea", "novilha nunca submetida a jugo", "Totalmente vermelha, sem defeito nem jugo (Nm 19:2)", "Exclusiva do rito de purificação de cadáver em Números 19."),
    ("turtledove", "bird", "Rola (Ave)", "תֹּר", "H8449", "indiferente", "adulta", "Ave limpa sem defeito", "Alternativa acessível para pessoas pobres em holocaustos, pecados e purificações (Lv 1:14; 5:7; 12:8)."),
    ("pigeon", "bird", "Pombinho", "בֶּן־יוֹנָה", "H3123", "indiferente", "jovem", "Ave limpa sem defeito", "Oferecido em par com outra ave na oferta pelo pecado e na purificação pós-parto (Lc 2:24)."),
    ("fine_flour", "grain", "Flor de Farinha de Trigo", "סֹלֶת", "H5560", "—", "moída fina", "Sem fermento nem mel (Lv 2:11)", "Base das ofertas de manjares (minchah) e acompanhamento obrigatório dos sacrifícios cruentos (Nm 15:4-9)."),
    ("olive_oil", "oil", "Azeite de Oliva Puro", "שֶׁמֶן", "H8081", "—", "batido/puro", "Puro, misturado ou ungido sobre a farinha", "Misturado à flor de farinha nas ofertas de manjares (exceto na oferta pelo pecado do pobre e na oferta de ciúmes)."),
    ("wine", "wine", "Vinho para Libação", "יַיִן / שֵׁכָר", "H3196", "—", "fermentado", "Derramado junto ao altar", "Medido em hins (1/4, 1/3 ou 1/2 him) conforme o porte do animal oferecido (Nm 15:5-10)."),
    ("frankincense", "incense", "Incenso Puro (Olíbano)", "לְבֹנָה", "H3828", "—", "resina aromática", "Totalmente queimado sobre o memorial", "Colocado sobre a oferta de manjares (omitido na oferta pelo pecado do pobre em Lv 5:11 e em Nm 5:15)."),
    ("salt", "salt", "Sal da Aliança", "מֶלַח", "H4417", "—", "mineral", "Obrigatório em toda oferta de manjares (Lv 2:13)", "Sinal perpétuo da aliança entre Deus e Israel ('sal da aliança do teu Deus')."),
    ("barley_sheaf", "grain", "Feixe das Primícias (Cevada)", "עֹמֶר", "H6016", "—", "primeira colheita", "Movido pelo sacerdote no dia seguinte ao sábado", "Marca o início da contagem de 50 dias até Pentecostes (Lv 23:10-14)."),
    ("two_loaves", "grain", "Dois Pães Levedados (Primícias de Trigo)", "שְׁתֵּי הַלֶּחֶם", "H3899", "—", "2/10 de efa", "Assados com fermento (não queimados no altar — Lv 23:17)", "Oferta movida exclusiva da Festa das Semanas / Pentecostes (Lv 23:17-20)."),
]

OCCASIONS_SEED = [
    ("daily_tamid", "Sacrifício Contínuo Diário (Tamid)", "תָּמִיד", "daily", "Todos os meses", "Todos os dias (manhã e tarde)", "Êx 29:38-42; Nm 28:3-8", "Dois cordeiros de um ano diariamente (1 pela manhã, 1 ao entardecer) com flor de farinha, azeite e vinho."),
    ("sabbath_musaf", "Oferta Adicional de Sábado", "שַׁבָּת", "weekly", "Todos os meses", "Cada 7º dia (Sábado)", "Nm 28:9-10", "Dois cordeiros adicionais de um ano, além do holocausto contínuo diário."),
    ("new_moon", "Festa da Lua Nova (Rosh Chodesh)", "רֹאשׁ חֹדֶשׁ", "monthly", "1º dia de cada mês lunar", "Dia 1 de cada mês (12 ou 13×/ano)", "Nm 28:11-15", "2 novilhos, 1 carneiro e 7 cordeiros em holocausto + 1 bode pelo pecado, além do Tamid."),
    ("passover_pesach", "Páscoa (Pesach)", "פֶּסַח", "annual_feast", "1º mês (Nisã/Abibe)", "14 de Nisã ao entardecer", "Êx 12:1-14; Lv 23:5; Nm 28:16", "1 cordeiro ou cabrito sem defeito por família/casa, assado e comido naquela noite."),
    ("unleavened_bread", "Festa dos Pães Asmos (Matzot)", "חַג הַמַּצּוֹת", "annual_feast", "1º mês (Nisã/Abibe)", "15 a 21 de Nisã (7 dias)", "Lv 23:6-8; Nm 28:17-25", "Em cada um dos 7 dias: 2 novilhos, 1 carneiro e 7 cordeiros em holocausto + 1 bode pelo pecado (total: 14 novilhos, 7 carneiros, 49 cordeiros, 7 bodes)."),
    ("firstfruits_omer", "Primícias (Omer de Cevada)", "רֵאשִׁית / עֹמֶר", "annual_feast", "1º mês (Nisã/Abibe)", "Dia seguinte ao sábado da Páscoa", "Lv 23:9-14", "Feixe das primícias movido + 1 cordeiro de um ano em holocausto."),
    ("pentecost_shavuot", "Festa das Semanas / Pentecostes (Shavuot)", "שָׁבוּעוֹת", "annual_feast", "3º mês (Sivã)", "50º dia após o Omer (1 dia)", "Lv 23:15-21; Nm 28:26-31", "Dois pães levedados movidos + holocaustos, oferta pelo pecado e pacíficas (com dupla tradição prescritiva em Nm 28 × Lv 23)."),
    ("trumpets_teruah", "Festa das Trombetas (Yom Teruah)", "יוֹם תְּרוּעָה", "annual_feast", "7º mês (Tishri)", "1º dia de Tishri", "Lv 23:23-25; Nm 29:1-6", "1 novilho, 1 carneiro e 7 cordeiros em holocausto + 1 bode pelo pecado (além do Tamid e da Lua Nova do 7º mês)."),
    ("day_of_atonement", "Dia da Expiação (Yom Kippur)", "יוֹם הַכִּפֻּרִים", "annual_feast", "7º mês (Tishri)", "10º dia de Tishri", "Lv 16:1-34; Nm 29:7-11", "Rito sumo-sacerdotal (1 novilho + 2 bodes em Lv 16) somado ao holocausto adicional da festa (1 novilho, 1 carneiro, 7 cordeiros + 1 bode em Nm 29:8-11)."),
    ("tabernacles_sukkot", "Festa dos Tabernáculos (Sukkot — 7 dias)", "חַג הַסֻּכּוֹת", "annual_feast", "7º mês (Tishri)", "15 a 21 de Tishri (7 dias)", "Lv 23:33-36; Nm 29:12-34", "Maior volume festivo do ano: novilhos em regressão diária (13, 12, 11, 10, 9, 8, 7 = 70 novilhos), 14 carneiros, 98 cordeiros e 7 bodes."),
    ("eighth_day_atzeret", "Oitavo Dia — Assembleia Solene (Shemini Atzeret)", "שְׁמִינִי עֲצֶרֶת", "annual_feast", "7º mês (Tishri)", "22º dia de Tishri", "Lv 23:36; Nm 29:35-38", "Encerramento solene após Sukkot: 1 novilho, 1 carneiro, 7 cordeiros em holocausto + 1 bode pelo pecado."),
    ("individual_sin", "Expiação de Pecado Involuntário Individual / Coletivo", "חַטָּאת", "occasional", "Conforme ocorrência", "Quando houver pecado involuntário", "Lv 4:1–5:13; Nm 15:22-29", "Animal graduado pela responsabilidade (Sumo Sacerdote/Congregação: novilho; Príncipe: bode; Povo comum: cabra/cordeira; Pobres: aves ou farinha)."),
    ("individual_guilt", "Reparação de Culpa / Restituição", "אָשָׁם", "occasional", "Conforme ocorrência", "Quando houver profanação ou fraude", "Lv 5:14–6:7; Nm 5:5-8", "1 carneiro sem defeito + restituição integral do dano acrescida de 20%."),
    ("peace_voluntary", "Ação de Graças, Voto ou Oferta Voluntária", "שְׁלָמִים", "occasional", "Conforme ocorrência", "Gratidão, voto ou devoção espontânea", "Lv 3:1-17; 7:11-21", "Bovino (macho ou fêmea), cordeiro ou cabra sem defeito, acompanhado de pães asmos e levedados na ação de graças."),
    ("purification_rites", "Purificações Rituais (Parto, Lepra, Fluxos, Nazireu)", "טָהֳרָה", "purification", "Conforme ocorrência", "Ao término do período de impureza ou voto", "Lv 12; Lv 14; Lv 15; Nm 6", "Conjunto específico de ofertas pelo pecado, holocausto e culpa para reintegração plena ao culto."),
    ("priestly_consecration", "Consagração Sacerdotal e Dedicação do Altar", "מִלֻּאִים", "consecration", "Inauguração", "7 dias de consagração + 8º dia", "Êx 29:1-37; Lv 8–9", "1 novilho pelo pecado e 2 carneiros (1 holocausto + 1 carneiro da consagração) por dia durante 7 dias."),
]

PRESCRIBED_RULES_SEED = [
    ("daily_tamid", "tamid", "priests", "Holocausto contínuo manhã e tarde", "lamb_male", 2.0, "animais/dia", "tamid", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 3, 8, "", "biblical_canon"),
    ("daily_tamid", "minchah", "priests", "Acompanhamento do Tamid (1/10 efa × 2)", "fine_flour", 0.2, "efa/dia", "tamid", 0, 0, "Totalmente queimado com o Tamid", "Nenhum", "Nenhum", "Nenhum", 4, 28, 5, 5, "Dois décimos de efa por dia (1 pela manhã, 1 à tarde).", "biblical_canon"),
    ("daily_tamid", "minchah", "priests", "Azeite batido do Tamid (1/4 him × 2)", "olive_oil", 0.5, "him/dia", "tamid", 0, 0, "Totalmente queimado", "Nenhum", "Nenhum", "Nenhum", 4, 28, 5, 5, "", "biblical_canon"),
    ("daily_tamid", "nesekh", "priests", "Libação diária do Tamid (1/4 him × 2)", "wine", 0.5, "him/dia", "tamid", 0, 0, "Derramado no lugar santo", "Nenhum", "Nenhum", "Nenhum", 4, 28, 7, 7, "", "biblical_canon"),

    ("sabbath_musaf", "olah", "priests", "Oferta adicional de Sábado (além do Tamid)", "lamb_male", 2.0, "animais", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 9, 10, "", "biblical_canon"),
    ("sabbath_musaf", "minchah", "priests", "Flor de farinha do Sábado (2/10 efa × 2)", "fine_flour", 0.4, "efa", "musaf", 0, 0, "Memorial", "Restante", "Nenhum", "Nenhum", 4, 28, 9, 9, "", "biblical_canon"),

    ("new_moon", "olah", "congregation", "Holocausto da Lua Nova", "bull", 2.0, "animais", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 11, 11, "", "biblical_canon"),
    ("new_moon", "olah", "congregation", "Holocausto da Lua Nova", "ram", 1.0, "animal", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 11, 11, "", "biblical_canon"),
    ("new_moon", "olah", "congregation", "Holocausto da Lua Nova", "lamb_male", 7.0, "animais", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 11, 11, "", "biblical_canon"),
    ("new_moon", "chatat", "congregation", "Oferta pelo pecado da Lua Nova", "goat_male", 1.0, "animal", "musaf", 0, 0, "Gordura interna", "Carne no lugar santo", "Nenhum", "Nenhum", 4, 28, 15, 15, "", "biblical_canon"),

    ("passover_pesach", "pesach", "individual", "Cordeiro/cabrito pascal por família", "lamb_male", 1.0, "animal/família", "feast_own", 0, 0, "Sangue e gordura", "Nenhum", "Assado e comido inteiro à noite", "Sobras queimadas ao amanhecer", 2, 12, 3, 10, "Pode ser cordeiro ou cabrito macho de 1 ano sem defeito (Êx 12:5).", "biblical_canon"),
    ("unleavened_bread", "olah", "congregation", "Holocausto dos 7 dias de Pães Asmos (2/dia)", "bull", 14.0, "animais (7 dias)", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 19, 24, "", "biblical_canon"),
    ("unleavened_bread", "olah", "congregation", "Holocausto dos 7 dias de Pães Asmos (1/dia)", "ram", 7.0, "animais (7 dias)", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 19, 24, "", "biblical_canon"),
    ("unleavened_bread", "olah", "congregation", "Holocausto dos 7 dias de Pães Asmos (7/dia)", "lamb_male", 49.0, "animais (7 dias)", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 19, 24, "", "biblical_canon"),
    ("unleavened_bread", "chatat", "congregation", "Oferta pelo pecado dos 7 dias (1/dia)", "goat_male", 7.0, "animais (7 dias)", "feast_own", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 28, 22, 24, "", "biblical_canon"),

    ("firstfruits_omer", "tenufah", "congregation", "Feixe das primícias da ceifa de cevada", "barley_sheaf", 1.0, "feixe (omer)", "feast_own", 0, 0, "Movido perante o altar", "Sacerdote", "Nenhum", "Nenhum", 3, 23, 10, 11, "", "biblical_canon"),
    ("firstfruits_omer", "olah", "congregation", "Holocausto das primícias", "lamb_male", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 3, 23, 12, 12, "", "biblical_canon"),

    ("pentecost_shavuot", "tenufah", "congregation", "Dois pães levedados das primícias do trigo", "two_loaves", 2.0, "pães", "feast_own", 0, 0, "Movidos (não queimados)", "Pertencem aos sacerdotes", "Nenhum", "Nenhum", 3, 23, 17, 20, "", "biblical_canon"),
    ("pentecost_shavuot", "olah", "congregation", "Holocausto de Pentecostes (Nm 28:27)", "bull", 2.0, "animais", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 27, 27, "Nota harmônica: Nm 28:27 lista 2 novilhos, 1 carneiro e 7 cordeiros; Lv 23:18 lista 1 novilho, 2 carneiros e 7 cordeiros.", "biblical_canon"),
    ("pentecost_shavuot", "olah", "congregation", "Holocausto de Pentecostes (Nm 28:27)", "ram", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 27, 27, "Lv 23:18 indica 2 carneiros no holocausto ligado aos dois pães.", "biblical_canon"),
    ("pentecost_shavuot", "olah", "congregation", "Holocausto de Pentecostes (Nm 28:27 / Lv 23:18)", "lamb_male", 7.0, "animais", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 28, 27, 27, "", "biblical_canon"),
    ("pentecost_shavuot", "chatat", "congregation", "Oferta pelo pecado de Pentecostes", "goat_male", 1.0, "animal", "feast_own", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 28, 30, 30, "", "biblical_canon"),
    ("pentecost_shavuot", "shelamim", "congregation", "Oferta pacífica de Pentecostes (Lv 23:19)", "lamb_male", 2.0, "animais", "feast_own", 0, 0, "Gordura", "Peito e coxa (sacerdotes)", "Nenhum (oferta congregacional)", "Nenhum", 3, 23, 19, 20, "", "biblical_canon"),

    ("trumpets_teruah", "olah", "congregation", "Holocausto da Festa das Trombetas", "bull", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 2, 2, "Oferecido além da Lua Nova do 7º mês e do Tamid diário (Nm 29:6).", "biblical_canon"),
    ("trumpets_teruah", "olah", "congregation", "Holocausto da Festa das Trombetas", "ram", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 2, 2, "", "biblical_canon"),
    ("trumpets_teruah", "olah", "congregation", "Holocausto da Festa das Trombetas", "lamb_male", 7.0, "animais", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 2, 2, "", "biblical_canon"),
    ("trumpets_teruah", "chatat", "congregation", "Oferta pelo pecado das Trombetas", "goat_male", 1.0, "animal", "feast_own", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 29, 5, 5, "", "biblical_canon"),

    ("day_of_atonement", "chatat", "priest_high", "Expiação pelo Sumo Sacerdote e sua casa (Lv 16:3)", "bull", 1.0, "animal", "feast_own", 0, 0, "Sangue no propiciatório; gordura no altar", "Nenhum", "Nenhum", "Carcaça queimada fora do arraial (Lv 16:27)", 3, 16, 3, 14, "", "biblical_canon"),
    ("day_of_atonement", "azazel", "priest_high", "Dois bodes: 1 imolado para o Senhor + 1 enviado a Azazel", "goat_male", 2.0, "animais", "feast_own", 0, 0, "Sangue do 1º bode no propiciatório", "Nenhum", "Nenhum", "1º queimado fora do arraial; 2º solto no deserto", 3, 16, 5, 22, "", "biblical_canon"),
    ("day_of_atonement", "olah", "priest_high", "Holocausto sacerdotal e do povo (Lv 16:3, 5, 24)", "ram", 2.0, "animais", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 3, 16, 3, 24, "1 carneiro pelo sumo sacerdote + 1 carneiro pelo povo.", "biblical_canon"),
    ("day_of_atonement", "olah", "congregation", "Holocausto adicional da festa (Nm 29:8)", "bull", 1.0, "animal", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 8, 8, "", "biblical_canon"),
    ("day_of_atonement", "olah", "congregation", "Holocausto adicional da festa (Nm 29:8)", "ram", 1.0, "animal", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 8, 8, "", "biblical_canon"),
    ("day_of_atonement", "olah", "congregation", "Holocausto adicional da festa (Nm 29:8)", "lamb_male", 7.0, "animais", "musaf", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 8, 8, "", "biblical_canon"),
    ("day_of_atonement", "chatat", "congregation", "Oferta adicional pelo pecado (Nm 29:11)", "goat_male", 1.0, "animal", "musaf", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 29, 11, 11, "", "biblical_canon"),

    ("tabernacles_sukkot", "olah", "congregation", "Novilhos em regressão diária (13+12+11+10+9+8+7)", "bull", 70.0, "animais (7 dias)", "feast_own", 0, 0, "Todos os animais", "Couros", "Nenhum", "Nenhum", 4, 29, 13, 34, "Total exato dos 7 dias de Sukkot (70 novilhos, tradicionalmente associados às 70 nações).", "biblical_canon"),
    ("tabernacles_sukkot", "olah", "congregation", "Carneiros de Sukkot (2/dia × 7 dias)", "ram", 14.0, "animais (7 dias)", "feast_own", 0, 0, "Todos os animais", "Couros", "Nenhum", "Nenhum", 4, 29, 13, 34, "", "biblical_canon"),
    ("tabernacles_sukkot", "olah", "congregation", "Cordeiros de Sukkot (14/dia × 7 dias)", "lamb_male", 98.0, "animais (7 dias)", "feast_own", 0, 0, "Todos os animais", "Couros", "Nenhum", "Nenhum", 4, 29, 13, 34, "", "biblical_canon"),
    ("tabernacles_sukkot", "chatat", "congregation", "Bodes pelo pecado de Sukkot (1/dia × 7 dias)", "goat_male", 7.0, "animais (7 dias)", "feast_own", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 29, 16, 34, "", "biblical_canon"),

    ("eighth_day_atzeret", "olah", "congregation", "Holocausto do 8º dia solene", "bull", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 36, 36, "", "biblical_canon"),
    ("eighth_day_atzeret", "olah", "congregation", "Holocausto do 8º dia solene", "ram", 1.0, "animal", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 36, 36, "", "biblical_canon"),
    ("eighth_day_atzeret", "olah", "congregation", "Holocausto do 8º dia solene", "lamb_male", 7.0, "animais", "feast_own", 0, 0, "Todo o animal", "Couro", "Nenhum", "Nenhum", 4, 29, 36, 36, "", "biblical_canon"),
    ("eighth_day_atzeret", "chatat", "congregation", "Oferta pelo pecado do 8º dia solene", "goat_male", 1.0, "animal", "feast_own", 0, 0, "Gordura", "Carne", "Nenhum", "Nenhum", 4, 29, 38, 38, "", "biblical_canon"),

    ("individual_sin", "chatat", "priest_high", "Pecado involuntário do Sumo Sacerdote", "bull", 1.0, "animal", "individual", 0, 0, "Gordura; sangue diante do véu", "Nenhum", "Nenhum", "Carcaça queimada fora do arraial", 3, 4, 3, 12, "", "biblical_canon"),
    ("individual_sin", "chatat", "congregation", "Pecado involuntário de toda a Congregação", "bull", 1.0, "animal", "individual", 0, 0, "Gordura; sangue diante do véu", "Nenhum", "Nenhum", "Carcaça queimada fora do arraial", 3, 4, 13, 21, "", "biblical_canon"),
    ("individual_sin", "chatat", "ruler", "Pecado involuntário de Príncipe / Líder", "goat_male", 1.0, "animal", "individual", 0, 0, "Gordura", "Carne comida pelos sacerdotes", "Nenhum", "Nenhum", 3, 4, 22, 26, "", "biblical_canon"),
    ("individual_sin", "chatat", "individual", "Pecado involuntário de Pessoa Comum (padrão)", "goat_female", 1.0, "animal", "individual", 0, 0, "Gordura", "Carne comida pelos sacerdotes", "Nenhum", "Nenhum", 3, 4, 27, 35, "Pode ser cabra (Lv 4:28) ou cordeira (Lv 4:32).", "biblical_canon"),
    ("individual_sin", "chatat", "poor_tier1", "Alternativa para Pobres (1º nível): 2 aves (1 pecado + 1 holocausto)", "turtledove", 2.0, "aves", "individual", 1, 1, "Sangue e 2ª ave queimada", "1ª ave comida pelos sacerdotes", "Nenhum", "Nenhum", 3, 5, 7, 10, "Duas rolas ou dois pombinhos (Lv 5:7).", "biblical_canon"),
    ("individual_sin", "chatat", "poor_tier2", "Alternativa para Extrema Pobreza (2º nível): 1/10 de efa de flor de farinha", "fine_flour", 0.1, "efa", "individual", 1, 2, "Punhado memorial (sem azeite nem incenso)", "Restante da farinha", "Nenhum", "Nenhum", 3, 5, 11, 13, "Única oferta pelo pecado sem sangue, proibidos azeite e incenso por ser oferta pelo pecado.", "biblical_canon"),

    ("individual_guilt", "asham", "individual", "Profanação sagrada ou fraude contra o próximo (+20% restituição)", "ram", 1.0, "animal", "individual", 0, 0, "Gordura", "Carne no átrio santo", "Nenhum", "Nenhum", 3, 5, 14, 19, "Exige restituição do principal + 1/5 (20%) antes da oferta.", "biblical_canon"),

    ("purification_rites", "olah", "individual", "Purificação pós-parto (padrão: cordeiro + pombinho)", "lamb_male", 1.0, "animal", "special", 0, 0, "Cordeiro queimado", "Pombinho (pecado)", "Nenhum", "Nenhum", 3, 12, 6, 7, "", "biblical_canon"),
    ("purification_rites", "olah", "poor_tier1", "Purificação pós-parto (pobres: 2 rolas ou 2 pombinhos — cf. Lc 2:24)", "pigeon", 2.0, "aves", "special", 1, 1, "1 ave (holocausto)", "1 ave (pecado)", "Nenhum", "Nenhum", 3, 12, 8, 8, "Oferta apresentada por José e Maria em Lucas 2:24.", "biblical_canon"),
    ("purification_rites", "parah_adumah", "congregation", "Rito da Novilha Vermelha (água da purificação de cadáver)", "heifer_red", 1.0, "animal", "special", 0, 0, "Sangue aspergido 7× para a Tenda", "Nenhum", "Nenhum", "Queimada inteira fora do arraial; cinzas guardadas", 4, 19, 2, 10, "", "biblical_canon"),
    ("purification_rites", "shelamim", "nazirite", "Conclusão do voto de Nazireu (1 cordeiro + 1 cordeira + 1 carneiro)", "ram", 1.0, "animal", "special", 0, 0, "Gordura e pães", "Espádua cozida + pães", "Carne do carneiro pacífico", "Cabelo raspado queimado sob o fogo", 4, 6, 13, 20, "", "biblical_canon"),
]

HISTORICAL_RECORDS_SEED = [
    ("patriarchal", "Ofertas de Caim e Abel", "narrative", "Caim e Abel", "Fora do Éden", "minchah / zevach", "Fruto da terra (Caim) e primogênitos do rebanho com gordura (Abel)", "Não especificada", "Primeira menção bíblica de culto sacrificial; distinção entre oferta aceita e rejeitada.", 1, 4, 3, 5, "Precedente pré-mosaico sem templo ou sacerdócio institucional."),
    ("patriarchal", "Holocaustos de Noé após o Dilúvio", "narrative", "Noé", "Montes de Ararate", "olah", "De todo animal limpo e de toda ave limpa", "Não especificada ('de todo animal limpo')", "Ação de graças pós-dilúvio e estabelecimento da aliança noética.", 1, 8, 20, 21, "Primeira ocorrência explícita do termo 'holocausto' (olah) e da distinção limpo/impuro no altar."),
    ("patriarchal", "Aliança de Deus com Abrão", "narrative", "Abrão", "Carvalhos de Manre (Hebrom)", "zevach", "Novilha (3 anos), cabra (3 anos), carneiro (3 anos), rola e pombinho", "5 animais (1 de cada)", "Rito de corte de aliança (berit) dividido em metades.", 1, 15, 9, 17, "Inclui exatamente as cinco espécies puras posteriormente codificadas na Lei."),
    ("patriarchal", "Sacrifício de Isaque e Substituição pelo Carneiro", "narrative", "Abraão", "Monte Moriá", "olah", "Carneiro preso pelos chifres no arbusto", "1 carneiro", "Substituição sacrificial providenciada por Deus no lugar do filho primogênito.", 1, 22, 2, 14, "Local identificado posteriormente com o monte do Templo em Jerusalém (2Cr 3:1)."),
    ("tabernacle", "Instituição e Celebração da Páscoa no Egito", "narrative", "Congregação de Israel", "Egito (Gósen)", "pesach", "Cordeiro ou cabrito macho de 1 ano sem defeito", "1 por família", "Preservação dos primogênitos de Israel e memorial da saída do Egito.", 2, 12, 3, 28, "Sangue aplicado diretamente nas ombreiras das casas antes da construção do altar."),
    ("tabernacle", "Aliança do Sinai e Aspersão do Sangue", "narrative", "Moisés e jovens israelitas", "Monte Sinai", "olah / shelamim", "Novilhos", "Não especificada", "Ratificação da aliança sinaitica com metade do sangue no altar e metade sobre o povo.", 2, 24, 4, 8, "Citado diretamente em Hebreus 9:18-20."),
    ("tabernacle", "Ofertas dos 12 Príncipes das Tribos (Dedicação do Altar)", "narrative", "Doze líderes das tribos", "Tabernáculo no deserto", "olah / chatat / shelamim", "Novilhos, carneiros, cordeiros, bodes e bois", "Total: 12 novilhos, 12 carneiros, 12 cordeiros (holocausto); 12 bodes (pecado); 24 bois, 60 carneiros, 60 bodes, 60 cordeiros (pacíficas) = 252 animais", "Dedicação inaugural do altar do Tabernáculo ao longo de 12 dias.", 4, 7, 1, 88, "Exemplo raro de inventário numérico completo de ofertas históricas relatadas."),
    ("first_temple", "Sacrifício de Davi na Eira de Araúna", "narrative", "Rei Davi", "Eira de Araúna (Jerusalém)", "olah / shelamim", "Bois de lavoura (com os aparelhos de madeira como lenha)", "Não especificada", "Intercessão e cessação da mortandade sobre Jerusalém.", 10, 24, 21, 25, "Define o local exato onde Salomão edificaria o altar do Primeiro Templo (1Cr 22:1)."),
    ("first_temple", "Dedicação do Templo de Salomão", "narrative", "Rei Salomão e todo o Israel", "Templo de Jerusalém", "olah / shelamim", "Bois e ovelhas", "22.000 bois e 120.000 ovelhas", "Consagração nacional do Primeiro Templo durante a Festa dos Tabernáculos.", 11, 8, 62, 66, "Maior relato numérico da Bíblia Hebraica; o altar de bronze foi insuficiente, consagrando-se o meio do átrio."),
    ("first_temple", "Desafio de Elias no Monte Carmelo", "narrative", "Profeta Elias", "Monte Carmelo", "olah", "1 novilho sobre altar restaurado com 12 pedras", "1 novilho", "Vindicação pública do culto exclusivo a YHWH contra os profetas de Baal.", 11, 18, 30, 39, "Ocorreu no reino do norte fora de Jerusalém em contexto profético extraordinário."),
    ("first_temple", "Reforma e Purificação do Templo por Ezequias", "narrative", "Rei Ezequias, sacerdotes e povo", "Templo de Jerusalém", "chatat / olah / shelamim", "7 novilhos, 7 carneiros, 7 cordeiros, 7 bodes (expiação) + 70 novilhos, 100 carneiros, 200 cordeiros (holocaustos) + 600 bois e 3.000 ovelhas (consagrados)", "3.998 animais relatados", "Reconsagração do Templo após anos de fechamento e idolatria.", 14, 29, 20, 36, "Incluiu holocaustos específicos por todo o Israel (as 12 tribos)."),
    ("first_temple", "Crítica Profética ao Culto sem Justiça", "prophetic_critique", "Isaías, Oséias, Amós, Miquéias, Malaquias", "Judá e Israel", "zevach / olah", "Holocaustos, carneiros, novilhos e animais defeituosos", "Retórico ('milhares de carneiros' — Mq 6:7)", "Denúncia da hipocrisia ritual: Deus rejeita sacrifícios desacompanhados de justiça, misericórdia e obediência.", 28, 6, 6, 6, "Ver também Is 1:11-17, Am 5:21-24, Mq 6:6-8 e Ml 1:6-14."),
    ("second_temple", "Restauração do Altar por Zorobabel e Jesua", "narrative", "Zorobabel, Jesua e exilados retornados", "Jerusalém (altar reconstruído)", "olah / tamid", "Holocaustos contínuos manhã e tarde + Festa dos Tabernáculos", "Conforme prescrito para cada dia", "Retomada imediata do culto sacrificial no 7º mês antes mesmo dos alicerces do Segundo Templo.", 15, 3, 2, 6, "Marca a transição para o culto do Segundo Templo."),
    ("second_temple", "Profecia da Interrupção do Sacrifício Contínuo", "vision", "Profeta Daniel", "Babilônia", "tamid", "Sacrifício contínuo (hatamid)", "Diário interrompido", "Visão profética da profanação do santuário e suspensão do Tamid.", 27, 8, 11, 13, "Ver também Dn 9:27, 11:31 e 12:11."),
    ("second_temple", "Visão do Templo Futuro de Ezequiel", "vision", "Profeta Ezequiel", "Visão de Jerusalém", "olah / chatat / asham / shelamim", "Novilhos, carneiros, cordeiros, bodes e medidas de farinha/azeite", "Calendário cultual de Ezequiel 45–46", "Programa escatológico/idealizado de pureza sacerdotal e culto no Templo restaurado.", 26, 45, 13, 25, "Apresenta variações específicas em relação a Números 28–29 (ex.: sacrifícios do príncipe)."),
    ("new_testament", "Purificação de Maria e Apresentação de Jesus", "nt_fulfillment", "José e Maria", "Templo de Jerusalém", "olah / chatat", "Um par de rolas ou dois pombinhos", "2 aves", "Cumprimento fiel da lei de Levítico 12:8 para famílias pobres.", 42, 2, 22, 24, "Confirma a vigência histórica da escala de pobreza no final do Segundo Templo."),
    ("new_testament", "Cristo como Cordeiro de Deus e Sacrifício Único", "nt_fulfillment", "Jesus Cristo (Sumo Sacerdote e Oferta)", "Gólgota / Santuário Celestial", "pesach / chatat / olah", "O próprio corpo e sangue de Cristo, sem mácula", "Uma vez por todas (ephapax — Hb 7:27; 10:10)", "Cumprimento definitivo e superação de todo o sistema sacrificial levítico.", 58, 9, 11, 14, "Ver também Jo 1:29, 1Co 5:7, Ef 5:2, Hb 10:1-18 e 1Pe 1:18-19."),
]

PERIODS_SEED = [
    ("patriarchal", 1, "Período Patriarcal", "c. 2000–1450 a.C.", "Altares familiares (Siquém, Betel, Hebrom, Berseba, Moriá)",
     "Ausência de templo central ou tribo sacerdotal separada; o patriarca oficia como sacerdote da família; altares de pedra ou terra.",
     "Gn 4:3-5; Gn 8:20; Gn 12:7-8; Gn 15:9-10; Gn 22:9-13; Jó 1:5"),
    ("tabernacle", 2, "Tabernáculo & Peregrinação", "c. 1450–1000 a.C.", "Tabernáculo móvel (Sinai, deserto, Siló, Gibeão)",
     "Codificação da Lei Sacrificial (Lv 1–7, 16; Nm 28–29); monopólio do sacerdócio araônico; santuário portátil.",
     "Êx 25–30; Lv 1–17; Nm 7; Nm 19; Nm 28–29; 1Sm 1:3"),
    ("first_temple", 3, "Primeiro Templo (Monarquia)", "c. 960–586 a.C.", "Templo de Salomão em Jerusalém",
     "Substituição do Tabernáculo por templo fixo; tensão entre culto em 'lugares altos' e centralização em Jerusalém (Ezequias e Josias); pregação profética contra ritualismo sem ética.",
     "1Rs 8; 2Rs 18; 2Rs 22–23; 2Cr 29–30; Is 1:11-17; Os 6:6; Am 5:21-24"),
    ("second_temple", 4, "Segundo Templo", "516 a.C. – 70 d.C.", "Templo reconstruído e ampliado por Herodes (Jerusalém)",
     "Centralização rigorosa em Jerusalém; peregrinações massivas nas 3 festas; desenvolvimento das tradições da Mishná (Seder Kodashim); cessação definitiva com a destruição de 70 d.C.",
     "Ed 3:2-6; Ed 6:16-18; Ne 10:32-39; Ml 1:6-14; Lc 2:22-24; Jo 2:13-16"),
    ("new_testament", 5, "Novo Testamento & Igreja Apostólica", "Século I d.C.", "Igreja (sacrifício espiritual) e Santuário Celestial",
     "Interpretação cristológica de Cristo como Páscoa (1Co 5:7), oferta pelo pecado e Sumo Sacerdote definitivo (Hb 7–10); substituição dos sacrifícios cruentos pela eucaristia, louvor, beneficência e entrega de vida (Rm 12:1; Hb 13:15-16).",
     "Jo 1:29; Rm 12:1; 1Co 5:7; Ef 5:2; Hb 7–10; 1Pe 1:19; 2:5"),
]

ARCHAEOLOGY_ANE_SEED = [
    ("zooarchaeology", "Tel Dan (Área Sagrada — Ferro II)", "Séculos X–VIII a.C.", "Ovinos, caprinos e bovinos jovens (ausência total de suínos)",
     "Escavações lideradas por Jonathan S. Greer demonstraram predomínio de ovelhas, cabras e gado jovem na área cúltica, com concentração estatisticamente significativa de porções direitas (úmero/fêmur direito) compatível com a porção sacerdotal de Lv 7:32-33 e ausência de ossos de porco.",
     "Lv 7:32-33; 1Rs 12:28-30", "Greer, J. S. (2013/2019), MDPI Religions 10(4), 254 — DOI: 10.3390/rel10040254", "CC BY 4.0"),
    ("zooarchaeology", "Tel Arad (Santuário de Judá — Ferro II)", "Séculos X–VIII a.C.", "Ovinos e caprinos jovens; altares de incenso com resíduos orgânicos",
     "Santuário israelita no Neguebe com pátio sacrificial, altar de pedras brutas (compatível com Êx 20:25) e dois altares de incenso na entrada do debir; perfil faunístico dominado por ovinos/caprinos jovens sem suínos.",
     "Êx 20:24-25; Lv 1:10; 2Rs 18:4", "Herzog, Z. / Aharoni, Y. — Tel Arad Excavations; síntese em MDPI Religions 2019", "CC BY 4.0"),
    ("zooarchaeology", "Tel Hazor (Área Cerimonial — Bronze Final e Ferro)", "Séculos XIV–IX a.C.", "Bovinos, ovinos e caprinos",
     "Conjuntos zooarqueológicos catalogados no ETANA revelam transição clara entre as práticas cultuais cananeias do Bronze Final e os depósitos faunísticos da ocupação israelita da Idade do Ferro.",
     "Js 11:10-13; 1Rs 9:15", "ETANA — Electronic Tools and Ancient Near Eastern Archives (Hazor Zooarchaeology)", "Acesso Aberto Acadêmico"),
    ("zooarchaeology", "Monte Ebal & Siló (Ferro I)", "Séculos XII–XI a.C.", "Ovinos, caprinos, bovinos e gamo (cervídeo puro)",
     "No Monte Ebal (estrutura atribuída a altar por A. Zertal) e em Siló (depósitos periféricos do santuário), 100% dos ossos identificados pertencem a espécies ruminantes puras permitidas pela dieta/culto bíblico, sem suínos nem equídeos.",
     "Dt 27:4-7; Js 8:30-35; 1Sm 1:3", "Zertal, A. / Horwitz, L. K. — Mount Ebal & Shiloh Faunal Reports", "Acesso Aberto Acadêmico"),
    ("zooarchaeology", "Nahal Tillah & Gezer (Open Context)", "Bronze Antigo / Ferro II", "Ovinos, caprinos e depósitos especiais (incluindo cães em Gezer)",
     "Datasets abertos do Open Context ilustram o contraste entre depósitos domésticos/funerários levantinos gerais (onde aparecem cães ou suínos em contextos filisteus/cananeus) e os recintos cúlticos israelitas.",
     "Dt 14:3-8; Is 65:4", "Open Context (opencontext.org) — Levantine Zooarchaeology Datasets", "CC BY 4.0"),
    ("ane_parallel", "Ugarit / Ras Shamra (Tabletes Cultuais — KTU 1.39, 1.41, 1.109)", "Século XIII a.C.", "Listas mensais de sacrifícios: šrp (holocausto) e šlmm (ofertas pacíficas)",
     "Os textos rituais ugaríticos usam cognatos semíticos diretos de termos hebraicos (šlmm ↔ shelamim; dbḥ ↔ zevach; mtn ↔ minchah) com listas mensais de touros, carneiros e aves, evidenciando vocabulário ritual compartilhado no Levante mas teologia monoteísta distinta em Israel.",
     "Lv 1–3; Nm 28–29", "ORACC / Pardee, D. (Ritual and Cult at Ugarit)", "CC BY-SA 3.0"),
]

MISHNAH_TARGETS = [
    ("Mishnah Zevachim", 1, 3, 1, 2, "Intenção (lishmah) na imolação dos sacrifícios"),
    ("Mishnah Zevachim", 5, 3, 4, 1, "Graus de santidade (Kodshei Kodashim vs. Kodashim Kalim) e locais de imolação/consumo"),
    ("Mishnah Zevachim", 6, 3, 1, 14, "Ritos das ofertas de aves (holocausto e oferta pelo pecado)"),
    ("Mishnah Zevachim", 10, 4, 28, 1, "Precedência entre sacrifícios (Tamid antes de Musaf; pecado antes de holocausto)"),
    ("Mishnah Zevachim", 14, 5, 12, 5, "História dos locais de sacrifício: Tabernáculo, Gilgal, Siló, Nobe, Gibeão e Jerusalém"),
    ("Mishnah Menachot", 1, 3, 2, 1, "Validade das ofertas de flor de farinha e proibição de fermento"),
    ("Mishnah Menachot", 5, 3, 2, 11, "Ofertas de manjares com e sem azeite/incenso (Lv 2:11; 5:11)"),
    ("Mishnah Menachot", 11, 3, 24, 5, "Pães da Proposição e Dois Pães de Pentecostes"),
    ("Mishnah Tamid", 1, 4, 28, 3, "Vigilância sacerdotal noturna e preparação do altar para o Tamid"),
    ("Mishnah Tamid", 3, 4, 28, 4, "Sorteio sacerdotal e abate do cordeiro do Tamid matinal"),
    ("Mishnah Tamid", 4, 3, 1, 6, "Esfola, corte e disposição das partes do cordeiro no altar"),
    ("Mishnah Yoma", 3, 3, 16, 3, "Imersões e vestes do Sumo Sacerdote no Dia da Expiação"),
    ("Mishnah Yoma", 4, 3, 16, 8, "Sorteio dos dois bodes: 'para o Senhor' e 'para Azazel'"),
    ("Mishnah Yoma", 5, 3, 16, 14, "Entrada com incenso e aspersão do sangue no Santo dos Santos"),
    ("Mishnah Yoma", 6, 3, 16, 21, "Confissão nacional e envio do bode emissário ao deserto"),
    ("Mishnah Keritot", 1, 3, 4, 2, "Os 36 pecados sujeitos a karet e oferta pelo pecado involuntário"),
    ("Mishnah Keritot", 2, 3, 5, 7, "Ofertas graduadas conforme a condição econômica do ofertante"),
    ("Mishnah Shekalim", 4, 2, 30, 12, "Uso do meio-siclo público para custear o Tamid e os Musafim"),
    ("Mishnah Pesachim", 5, 2, 12, 6, "Imolação do cordeiro pascal em três turnos no átrio do Templo"),
]

SACRIFICIAL_KEYWORDS_RE = re.compile(
    r"\b("
    r"sacrifice|sacrifices|sacrificial|offering|offerings|burnt\s+offering|"
    r"sin\s+offering|guilt\s+offering|trespass\s+offering|peace\s+offering|"
    r"meal\s+offering|grain\s+offering|drink\s+offering|libation|wave\s+offering|"
    r"heave\s+offering|incense|altar|atonement|passover|tabernacle|sanctuary|"
    r"priest|priesthood|levite|firstfruit|red\s+heifer|nazirite|scapegoat|blemish"
    r")\b",
    re.IGNORECASE,
)


def clean_ws(val: object) -> str:
    return re.sub(r"\s+", " ", str(val if val is not None else "")).strip()


def clean_sefaria_html(raw: object) -> str:
    if raw is None:
        return ""
    if isinstance(raw, list):
        parts = [clean_sefaria_html(x) for x in raw]
        return clean_ws(" ".join(p for p in parts if p))
    txt = html.unescape(str(raw))
    txt = re.sub(r"<br\s*/?>", " ", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    return clean_ws(txt)


def parse_ref_token(raw: str) -> tuple[int, int, int] | None:
    s = clean_ws(raw)
    if not s:
        return None
    m_usx = re.match(r"^([1-3]?[A-Z]{2,3})\s+(\d+):(\d+)", s)
    if m_usx:
        bk = USX_TO_BOOK.get(m_usx.group(1), 0)
        if bk > 0:
            return (bk, int(m_usx.group(2)), int(m_usx.group(3)))
    m_osis = re.match(r"^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)", s)
    if m_osis:
        bk = OSIS_TO_BOOK.get(m_osis.group(1).lower(), 0)
        if bk > 0:
            return (bk, int(m_osis.group(2)), int(m_osis.group(3)))
    return None


def http_get_bytes(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "EstudoBiblico-SacrificesBuilder/2.0"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def init_schema(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA temp_store = MEMORY;

        DROP TABLE IF EXISTS source_meta;
        DROP TABLE IF EXISTS sources;
        DROP TABLE IF EXISTS sacrifice_types;
        DROP TABLE IF EXISTS offering_elements;
        DROP TABLE IF EXISTS occasions;
        DROP TABLE IF EXISTS prescribed_rules;
        DROP TABLE IF EXISTS historical_records;
        DROP TABLE IF EXISTS historical_periods;
        DROP TABLE IF EXISTS commandments;
        DROP TABLE IF EXISTS topical_entries;
        DROP TABLE IF EXISTS nt_crossrefs;
        DROP TABLE IF EXISTS jewish_tradition;
        DROP TABLE IF EXISTS archaeology_ane;
        DROP TABLE IF EXISTS verse_index;

        CREATE TABLE source_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE sources (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            author_org TEXT NOT NULL,
            url TEXT NOT NULL,
            license TEXT NOT NULL,
            layer_role TEXT NOT NULL,
            notes_pt TEXT NOT NULL
        );

        CREATE TABLE sacrifice_types (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            name_pt TEXT NOT NULL,
            hebrew_term TEXT NOT NULL,
            translit TEXT NOT NULL,
            strong_hebrew TEXT NOT NULL,
            lxx_greek TEXT NOT NULL,
            nt_greek TEXT NOT NULL,
            category TEXT NOT NULL,
            mandatory_or_voluntary TEXT NOT NULL,
            purpose_pt TEXT NOT NULL,
            blood_rite_pt TEXT NOT NULL,
            burning_rite_pt TEXT NOT NULL,
            summary_pt TEXT NOT NULL
        );

        CREATE TABLE offering_elements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            kind TEXT NOT NULL,
            species_pt TEXT NOT NULL,
            hebrew_lemma TEXT NOT NULL,
            strong TEXT NOT NULL,
            sex TEXT NOT NULL,
            age_spec TEXT NOT NULL,
            blemish_rule TEXT NOT NULL,
            notes_pt TEXT NOT NULL
        );

        CREATE TABLE occasions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            name_pt TEXT NOT NULL,
            hebrew_name TEXT NOT NULL,
            cycle_type TEXT NOT NULL,
            hebrew_month TEXT NOT NULL,
            day_spec TEXT NOT NULL,
            primary_ref TEXT NOT NULL,
            description_pt TEXT NOT NULL
        );

        CREATE TABLE prescribed_rules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            occasion_code TEXT NOT NULL,
            sacrifice_type_code TEXT NOT NULL,
            offerer_role TEXT NOT NULL,
            condition_pt TEXT NOT NULL,
            element_code TEXT NOT NULL,
            quantity_num REAL NOT NULL DEFAULT 0,
            quantity_unit TEXT NOT NULL DEFAULT '',
            frequency_group TEXT NOT NULL DEFAULT 'individual',
            is_poverty_alt INTEGER NOT NULL DEFAULT 0,
            alt_tier INTEGER NOT NULL DEFAULT 0,
            parts_altar TEXT NOT NULL DEFAULT '',
            parts_priest TEXT NOT NULL DEFAULT '',
            parts_offerer TEXT NOT NULL DEFAULT '',
            parts_outside_camp TEXT NOT NULL DEFAULT '',
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse_start INTEGER NOT NULL,
            verse_end INTEGER NOT NULL,
            harmonic_note_pt TEXT NOT NULL DEFAULT '',
            source_id TEXT NOT NULL DEFAULT 'biblical_canon'
        );

        CREATE TABLE historical_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            period_code TEXT NOT NULL,
            title_pt TEXT NOT NULL,
            record_kind TEXT NOT NULL,
            offerer_name TEXT NOT NULL,
            location_name TEXT NOT NULL,
            sacrifice_type_code TEXT NOT NULL,
            elements_summary_pt TEXT NOT NULL,
            stated_quantities_pt TEXT NOT NULL,
            purpose_pt TEXT NOT NULL,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse_start INTEGER NOT NULL,
            verse_end INTEGER NOT NULL,
            notes_pt TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE historical_periods (
            code TEXT PRIMARY KEY,
            order_idx INTEGER NOT NULL,
            name_pt TEXT NOT NULL,
            approx_span TEXT NOT NULL,
            central_site TEXT NOT NULL,
            key_changes_pt TEXT NOT NULL,
            key_refs TEXT NOT NULL
        );

        CREATE TABLE commandments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cmd_number INTEGER NOT NULL,
            polarity TEXT NOT NULL,
            concept_en TEXT NOT NULL,
            ref_str TEXT NOT NULL,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            parashah TEXT NOT NULL DEFAULT '',
            mishneh_torah_book TEXT NOT NULL DEFAULT '',
            mishneh_torah_cat TEXT NOT NULL DEFAULT '',
            hebrew_snippet TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE topical_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subject TEXT NOT NULL,
            entry_text TEXT NOT NULL,
            refs_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE nt_crossrefs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ot_book INTEGER NOT NULL,
            ot_chapter INTEGER NOT NULL,
            ot_verse INTEGER NOT NULL,
            nt_book INTEGER NOT NULL,
            nt_chapter INTEGER NOT NULL,
            nt_verse INTEGER NOT NULL,
            votes INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE jewish_tradition (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tractate TEXT NOT NULL,
            chapter_num INTEGER NOT NULL,
            mishnah_num INTEGER NOT NULL,
            ref_en TEXT NOT NULL,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            topic_pt TEXT NOT NULL,
            text_he TEXT NOT NULL DEFAULT '',
            text_en TEXT NOT NULL DEFAULT '',
            version_title TEXT NOT NULL DEFAULT '',
            license TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE archaeology_ane (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            layer_type TEXT NOT NULL,
            site_or_corpus TEXT NOT NULL,
            period_label TEXT NOT NULL,
            species_or_motif TEXT NOT NULL,
            summary_pt TEXT NOT NULL,
            related_refs TEXT NOT NULL,
            citation_text TEXT NOT NULL,
            license TEXT NOT NULL
        );

        CREATE TABLE verse_index (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            entry_kind TEXT NOT NULL,
            entry_id INTEGER NOT NULL,
            badge_summary TEXT NOT NULL
        );
        """
    )
    conn.commit()


def create_indexes(conn: sqlite3.Connection) -> None:
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE INDEX idx_sac_rules_occ ON prescribed_rules (occasion_code);
        CREATE INDEX idx_sac_rules_type ON prescribed_rules (sacrifice_type_code);
        CREATE INDEX idx_sac_rules_elem ON prescribed_rules (element_code);
        CREATE INDEX idx_sac_rules_bcv ON prescribed_rules (book, chapter, verse_start);
        CREATE INDEX idx_sac_hist_period ON historical_records (period_code);
        CREATE INDEX idx_sac_hist_bcv ON historical_records (book, chapter, verse_start);
        CREATE INDEX idx_sac_cmd_bcv ON commandments (book, chapter, verse);
        CREATE INDEX idx_sac_xref_ot ON nt_crossrefs (ot_book, ot_chapter, ot_verse);
        CREATE INDEX idx_sac_xref_nt ON nt_crossrefs (nt_book, nt_chapter, nt_verse);
        CREATE INDEX idx_sac_mishnah_bcv ON jewish_tradition (book, chapter, verse);
        CREATE INDEX idx_sac_vindex_bcv ON verse_index (book, chapter, verse);
        CREATE INDEX idx_sac_vindex_bc ON verse_index (book, chapter);
        """
    )
    conn.commit()


def ingest_bible_data(conn: sqlite3.Connection, bible_data_dir: Path) -> tuple[int, int]:
    cur = conn.cursor()
    cmd_count = 0
    topic_count = 0

    cmd_csv = bible_data_dir / "BibleData-Commandments.csv"
    if cmd_csv.exists():
        rows_to_insert = []
        with cmd_csv.open("r", encoding="utf-8-sig", errors="ignore", newline="") as fh:
            reader = csv.DictReader(fh)
            for r in reader:
                concept = clean_ws(r.get("commandment_concept", ""))
                mt_book = clean_ws(r.get("mishneh_torah_book_name", ""))
                mt_cat = clean_ws(r.get("mishneh_torah_category", ""))
                p119 = clean_ws(r.get("p119f_category", ""))
                haystack = f"{concept} {mt_book} {mt_cat} {p119}"
                if not SACRIFICIAL_KEYWORDS_RE.search(haystack):
                    continue
                coords = parse_ref_token(r.get("reference_id", ""))
                if not coords:
                    continue
                bk, ch, vs = coords
                rows_to_insert.append((
                    int(clean_ws(r.get("commandment_number", "0")) or 0),
                    clean_ws(r.get("commandment_polarity", "")),
                    concept,
                    clean_ws(r.get("reference_id", "")),
                    bk, ch, vs,
                    clean_ws(r.get("scripture_parashah", "")),
                    mt_book,
                    mt_cat,
                    clean_ws(r.get("scripture_hebrew", ""))[:260],
                ))
        cur.executemany(
            """
            INSERT INTO commandments (
                cmd_number, polarity, concept_en, ref_str, book, chapter, verse,
                parashah, mishneh_torah_book, mishneh_torah_cat, hebrew_snippet
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows_to_insert,
        )
        cmd_count = len(rows_to_insert)

    naves_csv = bible_data_dir / "NavesTopicalDictionary.csv"
    if naves_csv.exists():
        topic_rows = []
        with naves_csv.open("r", encoding="utf-8-sig", errors="ignore", newline="") as fh:
            reader = csv.DictReader(fh)
            for r in reader:
                subj = clean_ws(r.get("subject", ""))
                entry = str(r.get("entry", "") or "").strip()
                if not subj or not entry:
                    continue
                if not SACRIFICIAL_KEYWORDS_RE.search(subj):
                    continue
                refs_found = []
                for m in re.finditer(r"\b([1-3]?[A-Z]{2,3}\s+\d+:\d+)\b", entry):
                    coords = parse_ref_token(m.group(1))
                    if coords and coords not in refs_found:
                        refs_found.append(coords)
                topic_rows.append((
                    subj,
                    entry[:4000],
                    json.dumps(
                        [{"book": b, "chapter": c, "verse": v} for (b, c, v) in refs_found[:60]],
                        ensure_ascii=False,
                    ),
                ))
        cur.executemany(
            "INSERT INTO topical_entries (subject, entry_text, refs_json) VALUES (?, ?, ?)",
            topic_rows,
        )
        topic_count = len(topic_rows)

    conn.commit()
    return cmd_count, topic_count


def ingest_openbible_crossrefs(
    conn: sqlite3.Connection,
    xref_zip_path: Path,
    sacrificial_verses: set[tuple[int, int, int]],
) -> int:
    if not xref_zip_path.exists():
        return 0

    cur = conn.cursor()
    inserted = []
    seen = set()

    with zipfile.ZipFile(xref_zip_path, "r") as zf:
        txt_name = zf.namelist()[0]
        with zf.open(txt_name) as raw_fh:
            for raw_line in io.TextIOWrapper(raw_fh, encoding="utf-8", errors="ignore"):
                line = raw_line.strip()
                if not line or line.startswith("#") or line.startswith("From "):
                    continue
                parts = line.split("\t")
                if len(parts) < 3:
                    continue
                votes = int(parts[2]) if parts[2].isdigit() else 0
                if votes < 3:
                    continue
                c_from = parse_ref_token(parts[0].split("-")[0])
                c_to = parse_ref_token(parts[1].split("-")[0])
                if not c_from or not c_to:
                    continue

                b1, ch1, v1 = c_from
                b2, ch2, v2 = c_to
                if b1 <= 39 and b2 >= 40 and (c_from in sacrificial_verses or c_to in sacrificial_verses):
                    key = (b1, ch1, v1, b2, ch2, v2)
                    if key not in seen:
                        seen.add(key)
                        inserted.append((b1, ch1, v1, b2, ch2, v2, votes))
                elif b2 <= 39 and b1 >= 40 and (c_from in sacrificial_verses or c_to in sacrificial_verses):
                    key = (b2, ch2, v2, b1, ch1, v1)
                    if key not in seen:
                        seen.add(key)
                        inserted.append((b2, ch2, v2, b1, ch1, v1, votes))

    inserted.sort(key=lambda x: (-x[6], x[0], x[1], x[2]))
    cur.executemany(
        """
        INSERT INTO nt_crossrefs (
            ot_book, ot_chapter, ot_verse, nt_book, nt_chapter, nt_verse, votes
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        inserted[:4500],
    )
    conn.commit()
    return min(len(inserted), 4500)


def open_license_priority(raw_lic: str) -> int:
    """
    Pontua apenas licenças abertas (0 = rejeitada/copyright fechado):
    3 = Public Domain / CC0
    2 = CC-BY / CC-BY-SA / MIT / GPL
    1 = CC-BY-NC / CC-BY-NC-SA (uso pessoal/não-comercial)
    """
    low = clean_ws(raw_lic).lower()
    if not low:
        return 0
    if "copyright" in low or "all rights reserved" in low or "unknown" in low:
        return 0
    if "public domain" in low or "cc0" in low or low == "pd":
        return 3
    if any(tag in low for tag in ("cc-by-nc", "cc by-nc")):
        return 1
    if any(tag in low for tag in ("cc-by", "cc by", "mit", "gpl")):
        return 2
    return 0


def pick_best_open_version(versions: list[dict], target_lang: str, require_text: bool = True) -> dict | None:
    best = None
    best_score = (0, 0)
    for ver in versions or []:
        if not isinstance(ver, dict):
            continue
        lang = clean_ws(ver.get("language", "") or ver.get("actualLanguage", "")).lower()
        if target_lang == "he" and not lang.startswith("he"):
            continue
        if target_lang == "en" and not lang.startswith("en"):
            continue
        lic_prio = open_license_priority(str(ver.get("license", "")))
        if lic_prio <= 0:
            continue
        txt = ver.get("text")
        if require_text and not (isinstance(txt, list) and len(txt) > 0):
            continue
        title_low = clean_ws(ver.get("versionTitle", "")).lower()
        title_bonus = 1 if any(k in title_low for k in ("mishnah yomit", "william davidson", "torat emet", "vilna", "sefaria")) else 0
        score = (lic_prio, title_bonus)
        if score > best_score:
            best = ver
            best_score = score
    return best


def ingest_sefaria_mishnah(conn: sqlite3.Connection, skip_network: bool = False) -> int:
    if skip_network:
        return 0

    cur = conn.cursor()
    rows = []
    used_versions_log = set()

    for tractate, m_ch, bk, ch, vs, topic_pt in MISHNAH_TARGETS:
        slug = urllib.parse.quote(f"{tractate}.{m_ch}".replace(" ", "_"))
        url_all = f"https://www.sefaria.org/api/v3/texts/{slug}?version=all"
        try:
            payload = json.loads(http_get_bytes(url_all, timeout=25).decode("utf-8", errors="ignore"))
            versions = payload.get("versions", [])
            he_ver = pick_best_open_version(versions, "he", require_text=True)
            en_ver = pick_best_open_version(versions, "en", require_text=True)

            # Fallback caso algum idioma não tenha vindo no `?version=all`, usando `available_versions`
            avail = payload.get("available_versions", [])
            if he_ver is None:
                cand_he = pick_best_open_version(avail, "he", require_text=False)
                if cand_he and cand_he.get("versionTitle"):
                    q = urllib.parse.quote(f"hebrew|{cand_he['versionTitle']}")
                    p2 = json.loads(http_get_bytes(f"https://www.sefaria.org/api/v3/texts/{slug}?version={q}", timeout=20).decode("utf-8", errors="ignore"))
                    he_ver = pick_best_open_version(p2.get("versions", []), "he", require_text=True)
            if en_ver is None:
                cand_en = pick_best_open_version(avail, "en", require_text=False)
                if cand_en and cand_en.get("versionTitle"):
                    q = urllib.parse.quote(f"english|{cand_en['versionTitle']}")
                    p2 = json.loads(http_get_bytes(f"https://www.sefaria.org/api/v3/texts/{slug}?version={q}", timeout=20).decode("utf-8", errors="ignore"))
                    en_ver = pick_best_open_version(p2.get("versions", []), "en", require_text=True)

            he_list = (he_ver.get("text") if he_ver else None) or []
            en_list = (en_ver.get("text") if en_ver else None) or []
            max_items = max(len(he_list), len(en_list))
            if max_items == 0:
                print(f"[Sacrifices] Aviso Sefaria ({tractate} {m_ch}): nenhuma versão aberta retornada.")
                continue

            ver_parts = []
            lic_parts = []
            if en_ver:
                ver_parts.append(f"EN: {clean_ws(en_ver.get('versionTitle', ''))}")
                lic_parts.append(clean_ws(en_ver.get("license", "")))
            if he_ver:
                ver_parts.append(f"HE: {clean_ws(he_ver.get('versionTitle', ''))}")
                lic_parts.append(clean_ws(he_ver.get("license", "")))

            ver_title = " | ".join(p for p in ver_parts if p) or "Sefaria Open Edition"
            ver_lic = " / ".join(dict.fromkeys(p for p in lic_parts if p)) or "Public Domain"
            used_versions_log.add(f"{ver_title} ({ver_lic})")

            for idx in range(min(max_items, 10)):
                he_txt = clean_sefaria_html(he_list[idx]) if idx < len(he_list) else ""
                en_txt = clean_sefaria_html(en_list[idx]) if idx < len(en_list) else ""
                if not he_txt and not en_txt:
                    continue
                rows.append((
                    tractate,
                    m_ch,
                    idx + 1,
                    f"{tractate} {m_ch}:{idx + 1}",
                    bk, ch, vs,
                    topic_pt,
                    he_txt[:1400],
                    en_txt[:1400],
                    ver_title,
                    ver_lic,
                ))
            time.sleep(0.3)
        except Exception as exc:
            print(f"[Sacrifices] Aviso Sefaria ({tractate} {m_ch}): {exc}")

    if rows:
        cur.executemany(
            """
            INSERT INTO jewish_tradition (
                tractate, chapter_num, mishnah_num, ref_en, book, chapter, verse,
                topic_pt, text_he, text_en, version_title, license
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        conn.commit()
    print(f"[Sacrifices] Sefaria Mishná aberta: {len(rows)} mishnayot | Versões: {sorted(used_versions_log)[:4]}")
    return len(rows)


def build_verse_index(conn: sqlite3.Connection) -> set[tuple[int, int, int]]:
    cur = conn.cursor()
    index_rows = []
    verse_set: set[tuple[int, int, int]] = set()

    for rid, sac_code, occ_code, bk, ch, v1, v2 in cur.execute(
        "SELECT id, sacrifice_type_code, occasion_code, book, chapter, verse_start, verse_end FROM prescribed_rules"
    ).fetchall():
        for v in range(v1, max(v1, v2) + 1):
            verse_set.add((bk, ch, v))
            index_rows.append((bk, ch, v, "prescribed", rid, f"Prescrição: {sac_code} ({occ_code})"))

    for hid, title_pt, rkind, bk, ch, v1, v2 in cur.execute(
        "SELECT id, title_pt, record_kind, book, chapter, verse_start, verse_end FROM historical_records"
    ).fetchall():
        for v in range(v1, max(v1, v2) + 1):
            verse_set.add((bk, ch, v))
            index_rows.append((bk, ch, v, rkind, hid, title_pt))

    for cid, cnum, concept, bk, ch, vs in cur.execute(
        "SELECT id, cmd_number, concept_en, book, chapter, verse FROM commandments"
    ).fetchall():
        verse_set.add((bk, ch, vs))
        index_rows.append((bk, ch, vs, "commandment", cid, f"Mandamento #{cnum}: {concept[:70]}"))

    for jid, ref_en, topic_pt, bk, ch, vs in cur.execute(
        "SELECT id, ref_en, topic_pt, book, chapter, verse FROM jewish_tradition"
    ).fetchall():
        verse_set.add((bk, ch, vs))
        index_rows.append((bk, ch, vs, "mishnah", jid, f"Mishná ({ref_en}): {topic_pt[:70]}"))

    cur.executemany(
        "INSERT INTO verse_index (book, chapter, verse, entry_kind, entry_id, badge_summary) VALUES (?, ?, ?, ?, ?, ?)",
        index_rows,
    )
    conn.commit()
    return verse_set


def build_database(
    output_db: Path,
    bible_data_dir: Path,
    xref_zip_path: Path,
    skip_sefaria: bool = False,
) -> None:
    if output_db.exists():
        output_db.unlink()
    output_db.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(output_db))
    init_schema(conn)
    cur = conn.cursor()

    cur.executemany(
        "INSERT INTO sources (id, name, author_org, url, license, layer_role, notes_pt) VALUES (?, ?, ?, ?, ?, ?, ?)",
        SOURCES_SEED,
    )
    cur.executemany(
        """
        INSERT INTO sacrifice_types (
            code, name_pt, hebrew_term, translit, strong_hebrew, lxx_greek, nt_greek,
            category, mandatory_or_voluntary, purpose_pt, blood_rite_pt, burning_rite_pt, summary_pt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        SACRIFICE_TYPES_SEED,
    )
    cur.executemany(
        """
        INSERT INTO offering_elements (
            code, kind, species_pt, hebrew_lemma, strong, sex, age_spec, blemish_rule, notes_pt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        ELEMENTS_SEED,
    )
    cur.executemany(
        """
        INSERT INTO occasions (
            code, name_pt, hebrew_name, cycle_type, hebrew_month, day_spec, primary_ref, description_pt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        OCCASIONS_SEED,
    )
    cur.executemany(
        """
        INSERT INTO prescribed_rules (
            occasion_code, sacrifice_type_code, offerer_role, condition_pt, element_code,
            quantity_num, quantity_unit, frequency_group, is_poverty_alt, alt_tier,
            parts_altar, parts_priest, parts_offerer, parts_outside_camp,
            book, chapter, verse_start, verse_end, harmonic_note_pt, source_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        PRESCRIBED_RULES_SEED,
    )
    cur.executemany(
        """
        INSERT INTO historical_records (
            period_code, title_pt, record_kind, offerer_name, location_name, sacrifice_type_code,
            elements_summary_pt, stated_quantities_pt, purpose_pt,
            book, chapter, verse_start, verse_end, notes_pt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        HISTORICAL_RECORDS_SEED,
    )
    cur.executemany(
        """
        INSERT INTO historical_periods (
            code, order_idx, name_pt, approx_span, central_site, key_changes_pt, key_refs
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        PERIODS_SEED,
    )
    cur.executemany(
        """
        INSERT INTO archaeology_ane (
            layer_type, site_or_corpus, period_label, species_or_motif,
            summary_pt, related_refs, citation_text, license
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        ARCHAEOLOGY_ANE_SEED,
    )
    conn.commit()

    cmd_cnt, topic_cnt = ingest_bible_data(conn, bible_data_dir)
    mishnah_cnt = ingest_sefaria_mishnah(conn, skip_network=skip_sefaria)
    sacrificial_verses = build_verse_index(conn)
    xref_cnt = ingest_openbible_crossrefs(conn, xref_zip_path, sacrificial_verses)

    xref_idx_rows = []
    for xid, ob, oc, ov, nb, nc, nv, votes in cur.execute(
        "SELECT id, ot_book, ot_chapter, ot_verse, nt_book, nt_chapter, nt_verse, votes FROM nt_crossrefs"
    ).fetchall():
        xref_idx_rows.append((ob, oc, ov, "nt_crossref", xid, f"Conexão NT: {BOOK_PT.get(nb, '')} {nc}:{nv} ({votes} votos)"))
        xref_idx_rows.append((nb, nc, nv, "nt_crossref", xid, f"Base sacrificial AT: {BOOK_PT.get(ob, '')} {oc}:{ov} ({votes} votos)"))
    cur.executemany(
        "INSERT INTO verse_index (book, chapter, verse, entry_kind, entry_id, badge_summary) VALUES (?, ?, ?, ?, ?, ?)",
        xref_idx_rows,
    )

    create_indexes(conn)

    total_verses_indexed = cur.execute("SELECT COUNT(DISTINCT book || ':' || chapter || ':' || verse) FROM verse_index").fetchone()[0]
    total_index_rows = cur.execute("SELECT COUNT(*) FROM verse_index").fetchone()[0]

    meta_rows = [
        ("project_id", "biblical_sacrifices"),
        ("display_name", "Sistema Sacrificial Bíblico"),
        ("author", "Curadoria Bíblica + BibleData (CC BY) + OpenBible + Sefaria + Zooarqueologia"),
        ("license", "CC BY 4.0 / CC BY-SA 4.0 / Public Domain"),
        ("edition", "Atlas & Calculadora Sacrificial AT/NT v2"),
        ("language", "mixed"),
        ("testament", "OT_NT"),
        ("schema_version", "2"),
        ("built_at", datetime.datetime.now(datetime.timezone.utc).isoformat()),
        ("books_count", "66"),
        ("verses_count", str(total_verses_indexed)),
        ("tokens_count", str(total_index_rows)),
        ("types_count", str(len(SACRIFICE_TYPES_SEED))),
        ("rules_count", str(len(PRESCRIBED_RULES_SEED))),
        ("historical_count", str(len(HISTORICAL_RECORDS_SEED))),
        ("commandments_count", str(cmd_cnt)),
        ("topics_count", str(topic_cnt)),
        ("crossrefs_count", str(xref_cnt)),
        ("mishnah_count", str(mishnah_cnt)),
    ]
    cur.executemany("INSERT INTO source_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    cur.execute("VACUUM")
    conn.close()

    size_kb = output_db.stat().st_size / 1024.0
    print(
        f"[Sacrifices] Banco gerado com sucesso: {output_db} ({size_kb:.1f} KB | "
        f"Tipos={len(SACRIFICE_TYPES_SEED)}, Regras={len(PRESCRIBED_RULES_SEED)}, "
        f"Relatos={len(HISTORICAL_RECORDS_SEED)}, Mandamentos={cmd_cnt}, Tópicos={topic_cnt}, "
        f"CrossRefs={xref_cnt}, Mishná={mishnah_cnt}, VersículosIndexados={total_verses_indexed})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compila biblical_sacrifices.db para o aplicativo de estudo bíblico.")
    parser.add_argument("--output", required=True, help="Caminho de saída de biblical_sacrifices.db")
    parser.add_argument("--bible-data-dir", default="/tmp/sac_build/bible_data", help="Clone local de bradystephenson/bible-data")
    parser.add_argument("--xref-zip", default="/tmp/sac_build/cross-references.zip", help="ZIP oficial do OpenBible.info")
    parser.add_argument("--skip-sefaria", action="store_true", help="Pula consulta à API do Sefaria")
    args = parser.parse_args()
    build_database(
        Path(args.output).resolve(),
        Path(args.bible_data_dir).resolve(),
        Path(args.xref_zip).resolve(),
        skip_sefaria=args.skip_sefaria,
    )


if __name__ == "__main__":
    main()

# FIM build_biblical_sacrifices.py
