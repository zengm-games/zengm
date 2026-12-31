# Cinématique : notre moteur mesuré contre le jeu réel (2026-09-25)

Étape A du chantier « modèle + RL » : avant d'entraîner quoi que ce soit, mesurer.
Jusqu'ici le moteur était validé sur ses **chiffres** (17 stats d'équipe dans ±10 %
de la ligue réelle). **Rien** ne validait ses **mouvements**. Ce rapport est cette
mesure — et la trace des deux erreurs de méthode qu'il a fallu corriger pour qu'elle
veuille dire quelque chose.

## 1. Dispositif

|                 | Réel                                                                                 | Moteur                                                            |
| --------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Source          | SportVU 2015-16, 25 Hz, identité joueur (`github.com/linouk23/NBA-Player-Movements`) | `cli.ts simulate --trajectory 2` (30 Hz → re-échantillonné 25 Hz) |
| Volume          | 12 matchs, **5 185 possessions**, 33,7 h de jeu                                      | 6 matchs, **1 197 possessions**                                   |
| Unité d'analyse | la possession (un événement SportVU)                                                 | la possession (changement de possession ou reset du shot clock)   |
| Méthode         | pourcentiles **par possession**, puis médiane inter-possessions                      | identique                                                         |

Un seul module calcule les deux côtés (`ml/tracking/kinematics.py`) : deux
implémentations auraient mesuré nos hypothèses. **9 tests** sur trajectoires
synthétiques à réponse connue (ligne droite, cercle à vitesse constante, freinage de
6 m/s², rectangle d'espacement, teleportation) — ils ont attrapé les deux erreurs
ci-dessous, ce qui est exactement leur raison d'être.

### Erreur 1 — concaténer des possessions

Première version : « 211 445 frames mais 9,0 s de durée ». Chaque événement SportVU
repart de sa propre horloge ; en concaténant les possessions d'un match, on calculait
des vitesses **entre** la fin d'une possession et le début de la suivante. Corrigé :
agrégation par possession.

### Erreur 2 — dériver au pas de 40 ms d'un flux optique

Deuxième version : le réel affichait **1,81 %** d'accélérations « physiquement
impossibles » contre **0,825 %** pour notre moteur — conclusion : « notre moteur est
plus lisse que le basket réel ». Faux, et faux pour une raison de mesure : SportVU est
un suivi optique **bruyant**, et une différence finie à 40 ms convertit une erreur de
position de quelques centimètres en accélération de ~20 m/s². La grandeur mesurait le
capteur, pas le joueur.

Corrigé par une **différence centrée sur 0,2 s** (5 frames), identique des deux côtés.
Deux bugs supplémentaires débusqués au passage par les tests :

- un dénominateur à 0,4 s pour des vitesses comparées sur 0,2 s → **toutes les
  accélérations et vitesses angulaires divisées par deux** ;
- une accélération tangentielle obtenue en **projectant la différence vectorielle**,
  qui invente ~1,6 m/s² de fausse décélération sur toute trajectoire courbe — soit
  une punition exacte des joueurs qui tournent. Remplacé par la dérivée de la norme.

## 2. Écarts mesurés, estimateur corrigé

État de départ, moteur **1.2.0** ; l'étape A′ (§8) a depuis déplacé ces chiffres, et
`reports/kinematique-moteur.json` porte désormais le moteur 1.3.0.

### Grandeurs robustes (positions seules, insensibles au bruit)

| Grandeur                           | Réel    | Moteur  | Rapport             |
| ---------------------------------- | ------- | ------- | ------------------- |
| **Aire d'enveloppe offensive** p50 | 45,1 m² | 31,4 m² | **0,69**            |
| idem p90                           | 76,0 m² | 42,8 m² | **0,56**            |
| idem p99                           | 85,7 m² | 47,8 m² | **0,56**            |
| **Plus proche coéquipier** p50     | 3,98 m  | 2,68 m  | **0,67**            |
| idem p99                           | 9,44 m  | 7,32 m  | 0,78                |
| Contention défensive p50           | 2,20 m  | 2,77 m  | 1,26                |
| idem p90                           | 4,61 m  | 4,63 m  | **1,00**            |
| Distance par minute p50            | 102,6 m | 98,4 m  | 0,96                |
| idem p90                           | 134,6 m | 134,7 m | **1,00**            |
| Séparation porteur-ballon p50      | 0,49 m  | 0,00 m  | artefact connu (§4) |

### Grandeurs dérivées (vitesse, accélération, rotation)

| Grandeur               | Réel       | Moteur     | Rapport                  |
| ---------------------- | ---------- | ---------- | ------------------------ |
| Vitesse p50            | 1,42 m/s   | 0,96 m/s   | **0,68**                 |
| Vitesse p90            | 3,65       | 3,60       | **0,98**                 |
| Vitesse p99            | 4,93       | 3,86       | **0,78**                 |
| Vitesse max            | 5,53       | 3,95       | **0,71**                 |
| Accélération p50       | 0,00 m/s²  | 0,12 m/s²  | le réel glisse, pas nous |
| Accélération p90       | 1,72       | 2,15       | 1,25                     |
| Décélération p99       | 3,96       | 7,73       | **1,95**                 |
| Vitesse angulaire p50  | 0,43 rad/s | 0,43 rad/s | **1,01**                 |
| Vitesse angulaire p90  | 1,77       | 2,50       | **1,41**                 |
| Vitesse angulaire p99  | 5,13       | 11,47      | **2,24**                 |
| Échantillons > 12 m/s² | 0,057 %    | 0,146 %    | 2,6×                     |
| Échantillons > 10 m/s  | 0,014 %    | 0,101 %    | 7,0×                     |

## 3. Ce que dit la mesure (et ce qu'elle ne dit plus)

1. **Le défaut maître est l'espacement, et il est géométrique.** L'attaque occupe une
   enveloppe de 31-48 m² là où la ligue est à 45-86 m² : au p90, nous sommes à **56 %
   de la surface réelle**. Le plus-proche-coéquipier médian confirme (2,68 m contre
   3,98). La cause désignée — `OFFENSE_SPOTS` (`engine/src/court.ts`) — **n'était
   qu'à moitié la bonne** : l'étape A′ (§8) montre une carte de spots effectivement
   fausse, mais un défaut plus gros encore dans l'**affectation** des spots et dans
   l'occupation du couloir du porteur. Et corriger les deux ne referme pas
   l'enveloppe agrégée : la perte restante est dans la transition.
2. **Nos joueurs ne sprintent pas, mais se déplacent trop peu à basse allure.** Le p90
   de vitesse colle exactement (0,98) : la croisière est juste. Le p99/max est à
   71-78 %. L'explication « des routes trop courtes ne demandent jamais le sprint »
   était **fausse** : c'est le frottement d'intégration (`* 0,97` par tick) qui plafonne
   la vitesse utile à ~4,3 m/s, quel que soit l'attribut — `maxPlayerSpeed` (4,5 à
   8 m/s) est inatteignable par construction. Mesuré et chiffré au §8.4. En miroir, le
   p50 réel (1,42 contre 0,96) est le « petit pied », l'ajustement permanent du joueur
   sans ballon, que notre oscillation sinusoïdale ne reproduit pas.
3. **Mes conclusion précédente sur les rotations était inversée.** J'avais écrit
   « nos joueurs changent deux fois moins souvent de direction ». Avec l'estimateur
   corrigé : le **p50 correspond exactement** (0,43 contre 0,43) et ce sont les
   **queues qui dérapent** — p99 à 2,24×, décélération p99 à 1,95×. Le moteur ne
   manque pas de vivacité, il est **brutal dans ses changements** : à 11 rad/s un
   joueur pivote de 640°/s, ce qu'aucun corps ne fait. Signature attendue du
   rafraîchissement des cibles tous les 6 ticks (`moveRefreshTicks`) et de
   l'oscillation ajoutée à la cible.
4. **La charge de travail totale est juste** (102,6 vs 98,4 m par minute ; p90 à
   1,00). Le moteur ne sous-joue pas : il joue **mal distribué dans l'espace et le
   temps**.

## 4. Deux artefacts identifiés, non corrigés dans le moteur

- **Séparation porteur-ballon nulle** : le moteur place le ballon au centre du
  porteur. C'est **volontaire** et déjà corrigé à l'affichage par `avatar.ts` (main +
  dribble). Le chiffre 0,00 dans ce tableau mesure le modèle interne, pas l'écran.
- **Taux d'échantillons « impossibles »** : notre moteur est 2,6× plus saccadé et 7×
  plus souvent au-dessus de 10 m/s que le flux réel. Ce n'est pas un seuil de
  nettoyage : c'est la mesure du §3.3.

## 5. Prochain pas — et sa vraie nature

> Fait depuis : l'étape A′ est décrite au §8, la porte cinématique au §9.

Corriger l'espacement et le lissage est un changement de **positions dans le moteur**,
donc il déclenche le protocole déjà suivi deux fois cette semaine :

1. mesurer la dérive des 17 stats (60 matchs, ~25 s) ;
2. retoucher uniquement les leviers statistiques ;
3. re-mesurer 200 matchs par politique ;
4. monter `ENGINE_VERSION` (un rejeu est une re-simulation) ;
5. **ajouter ici la porte de test cinématique** — elle serait rouge aujourd'hui, ce
   qui n'est pas une information ; après correction, elle fige le référentiel.

Par ordre d'effet mesuré : espacement (`OFFENSE_SPOTS`), puis lissage de l'intention
(oscillation et cadence de rafraîchissement), puis vitesse de pointe — qui devrait
revenir seul une fois l'espacement corrigé.

**Les deux prédictions de ce paragraphe se sont défaite** (§8.4 et §8.5) : ni
l'espacement seul, ni la cadence d'oscillation n'ont produit l'effet attendu, et la
vitesse de pointe n'est pas revenue « seule » — elle est bornée par une constante de
physique. C'est le motif pour lequel chaque palier a été remesuré séparément.

## 6. Réserves

- **2015-16 est une ère moins espacée que 2024** : si nous sommes à 56 % de
  l'enveloppe réelle de 2016 au p90, l'écart au basket d'aujourd'hui est plus grand.
  La cinématique est intemporelle, la tactique non — ce référentiel doit donc servir
  aux vitesses, appuis et espacement, pas aux systèmes de jeu.
- **La possession réelle est inférée** (équipe la plus proche du ballon), le SportVU ne
  la marque pas dans `moments`. La même inférence est appliquée aux deux côtés, donc
  elle ne fausse pas la comparaison — mais ce n'est pas la vérité terrain.
- **Baseline de 0,2 s** : elle atténue les efforts très courts (< 0,4 s). Choix
  assumé et documenté, identique des deux côtés ; un « first step » explosif réel est
  donc sous-estimé dans les deux colonnes.
- **Licence du jeu de données non spécifiée** sur la fiche Hugging Face (et données
  dérivées de la NBA). Usage local de mesure ; **aucun fichier de données n'est versé
  au dépôt** (`ml/data/tracking/` est ignoré). À trancher avant toute redistribution
  d'un modèle entraîné dessus.

## 7. Reproduction

```bash
cd zengm2d/ml
.venv/bin/python -m unittest discover -s tests -p "test_kinematics.py"   # 9 tests
.venv/bin/python tracking/ingest.py real --games 12 --out ../reports/kinematique-reel.json
cd ../engine && node cli.ts simulate --games 6 --trajectory 2 --trajectory-out /tmp/eng.json
cd ../ml && .venv/bin/python tracking/ingest.py engine --glob "/tmp/eng-*.json" \
    --out ../reports/kinematique-moteur.json
.venv/bin/python tracking/ingest.py compare --real ../reports/kinematique-reel.json \
    --engine ../reports/kinematique-moteur.json \
    --out ../reports/kinematique-reelle-vs-moteur.json
# Porte (§9) : sort 1 si une bande de comportement est franchie.
.venv/bin/python tracking/ingest.py gate --real ../reports/kinematique-reel.json \
    --engine ../reports/kinematique-moteur.json
.venv/bin/python -m unittest discover -s tests        # 17 tests
```

Dépendances : `py7zr`, `pandas` dans `ml/.venv` (installées par
`uv pip install --python .venv/bin/python`). Le téléchargement pèse ~6 Mo par match
et se décompresse en ~104 Mo : les extraits sont supprimés à chaque match, les
archives aussi (3,6 Go pour la saison complète, 66 Go extraits).

## 8. Étape A′ : ce qui a été corrigé, ce que la mesure rend (moteur 1.3.0)

Même dispositif, mêmes graines, mêmes 6 matchs : seul le comportement de mouvement a
changé, avec des A/B intermédiaires sur les mêmes graines pour ne pas attribuer au
hasard un écart de deux matchs.

### 8.1 Quatre corrections, chacune mesurée isolément

| #   | Changement                                                                                                                                        | Fichier                                | Motif mesuré                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Carte des spots refaite sur un vrai demi-terrain (coins contre la ligne de fond, slots sur l'arc, poste au block, tête à 8,7 m)                   | `engine/src/court.ts`                  | les « corners » à 7,6 m de profondeur et 6 m latéral étaient des ailes profondes                                                 |
| 2   | **Affectation maximin** `widestSpotSubset` : le sous-ensemble de spots qui s'épargne le mieux, porteur compris, second critère = surface couverte | `engine/src/court.ts`, `simulation.ts` | le critère « loin du porteur » laissait les quatre hommes du même côté et le corner opposé vide (21 m² réalisés pour 50 offerts) |
| 3   | **Clear out** : un coéquipier dont le spot est dans le couloir du porteur en est écarté, en continu (fusion de direction sous 0,5 m)              | `engine/src/policy/movement.ts`        | le porteur était l'homme le plus proche d'un attaquant dans **57 %** des frames posées (48 % avant la nouvelle carte), à ~0,8 m  |
| 4   | **Frein avant l'arrivée** (vitesse plafonnée par `√(2·a·d)`, plancher 1,2 m/s) et **séparation des corps par pas borné** (0,02 m/tick)            | `engine/src/physics.ts`                | demi-tour p99 à 11,5 rad/s (640°/s), décélération p99 à 7,7 m/s², et 9,99 m/s de pointe inventés par un téléport de séparation   |

### 8.2 Avant / après sur les mêmes 6 matchs

| Grandeur                               | Réel    | 1.2.0           | **1.3.0**                                           | rapport               |
| -------------------------------------- | ------- | --------------- | --------------------------------------------------- | --------------------- |
| Vitesse angulaire p90                  | 1,77    | 2,50            | **1,70**                                            | **0,96** (était 1,41) |
| Vitesse angulaire p99                  | 5,13    | 11,47           | **7,67**                                            | **1,50** (était 2,24) |
| Décélération p90                       | 1,64    | 1,88            | **1,33**                                            | 0,81 (était 1,15)     |
| Décélération p99                       | 3,96    | 7,73            | **6,20**                                            | **1,56** (était 1,95) |
| Accélération p90                       | 1,72    | 2,15            | **1,63**                                            | **0,94** (était 1,25) |
| Accélération p99                       | 3,90    | 4,50            | 4,10                                                | 1,05                  |
| Échantillons > 12 m/s²                 | 0,057 % | 0,146 %         | **0,128 %**                                         | 2,25× (était 2,6×)    |
| Échantillons > 10 m/s                  | 0,014 % | 0,101 %         | **0,082 %**                                         | 5,7× (était 7,0×)     |
| Pair la plus proche, demi-terrain posé | —       | 1,71-1,83 m     | **2,29 m**                                          | —                     |
| Porteur comme voisin le plus proche    | —       | 48 % des frames | **45 %** (57 % avec la carte seule, sans clear out) | —                     |
| Contention p50                         | 2,20    | 2,77            | **2,37**                                            | 1,08 (était 1,26)     |
| Distance par minute p50                | 102,6   | 98,4            | **102,2**                                           | **1,00**              |
| Vitesse p50                            | 1,42    | 0,96            | **1,05**                                            | 0,74                  |
| Plus-proche-coéquipier p50             | 3,98    | 2,68            | **2,82**                                            | 0,71                  |
| **Aire d'enveloppe p50**               | 45,1    | 31,4            | 26,5                                                | **0,59 — régressé**   |
| **Aire d'enveloppe p90**               | 76,0    | 42,8            | 36,3                                                | **0,48 — régressé**   |

Contract de calibration : **0 des 17 stats hors tolérance** en heuristique, pire écart
5,9 % sur 200 matchs — aucun levier statistique n'a eu à être retouché, comme pour les
écrans. `ENGINE_VERSION` 1.3.0.

### 8.3 Ce que la mesure dit maintenant

1. **Les appuis sont devenus plausibles.** Les trois grandeurs qui décrivent un
   changement de direction brutal (rotation p90/p99, décélération p99, accélération p90)
   ont été réduites de 30 à 45 % et deux reviennent dans la bande du réel.
2. **L'empilement porteur/coéquipier recule** (57 → 45 % des frames, voisin le plus
   proche 1,75 → 2,29 m) mais ne disparaît pas : le reste est le poste qui vient
   serrer l'écran et le coupeur qui entre dans le couloir, deux situations où se
   toucher est du basket.
3. **L'enveloppe agrégée a baissé, et c'est une information, pas un accident.** La
   nouvelle carte place les hommes _plus bas_ (coins à 1,5 m de la ligne de fond) : à
   surface statique égale, l'étalement longitudinal qui faisait l'aire de l'ancienne
   carte était un artefact — ses « corners » à 7,6 m de profondeur jouaient au
   milieu du terrain. Sur possession posée (frame du tir), l'aire passe de 34,1 à
   30,5 m² seulement, et son p90 de 49,4 à **52,7** ; la perte agrégée vient du tiers
   de frames en transition, où nos cinq attaquants voyagent en paquet au lieu de
   courir les couloirs. C'est le défaut n°1 ouvert.
   Méthode de ce découpage (à reproduire à la main sur les mêmes fichiers de
   trajectoire) : possession = segment entre deux resets du shot clock, frame retenue
   = l'avant-dernière avant le tir, et buckets par shot clock (>18 = transition, qui
   représente 41 % de nos frames).

### 8.4 Ce qui a été testé et rejeté, avec les chiffres

- **Cadence d'appui plus nerveuse** (oscillation de 5,5 s ramenée à 2,2 s / 1,5 s) :
  vitesse médiane bien montée (1,42 visé, 1,80 obtenu — trop) mais accélération p90 à
  **2,01×** du réel, demi-tour p99 à **2,46×**, distance par minute à 1,19×. Rejeté :
  un joueur qui s'agite n'est pas un joueur qui marche.
- **Relâcher le frottement d'intégration** (0,97 → 0,99) : la pointe monte à 6,66 m/s
  (réel 4,93 au p99) et l'accélération p90 à 3,37 (réel 1,72). À 0,975, le p99 de
  vitesse tombe juste (4,60) mais la médiane glisse à 0,91. Rejeté en l'état : la
  constante ne peut pas并同时 façonner le milieu **et** la queue de la distribution.
  La vitesse de pointe réelle suppose de retoucher le barème `speed` → m/s de la
  spec 6.1, ce qui change la valeur scouting de l'attribut — décision à prendre, pas
  une constante à ajuster.
- **Élargir le rayon d'arrivée** (0,05 → 0,10 → 0,18 m) : 11 puis 21 % de vitesse
  médiane perdus. Le seuil de 5 cm reste, documenté dans `physics.ts`.

### 8.5 Défauts ouverts, dans l'ordre d'effet mesuré

1. **Transition en paquet** — l'aire d'enveloppe des frames de break (41 % du temps de
   jeu) est à ~20 m² contre ~45 en pose. Un réalisme de couloirs (deux coureurs aux
   coins, un trailer à la tête) se joue ici, pas dans les spots de demi-terrain.
2. **Pas de marche soutenue** — la vitesse médiane (0,74 du réel) demande des
   déplacements **rectilignes** d'un spot à l'autre (le « pass and vibrate »), pas une
   oscillation plus nerveuse : c'est exactement ce que la couche apprentissage (étape
   B) doit apprendre plutôt que nous l'écrivions à la main.
3. **Vitesse de pointe bornée par le frottement** — voir §8.4, arbitrage de spec ouvert.
4. **Rayon du ballon tenu à 0** — le moteur place le ballon au centre du porteur ;
   corrigé à l'affichage seulement (§4).

## 9. Porte cinématique

`ml/tracking/ingest.py gate --real ../reports/kinematique-reel.json --engine
../reports/kinematique-moteur.json` évalue 15 clauses et sort 1 si une bande est
franchie. Deux natures de clauses : des **bandes de rapport** sur ce qui est calé au
réel (rotation et accélération p90, contention, distance par minute, vitesse p90), et
des **planchers/plafonds absolus** sur ce qui ne l'est pas encore (aire d'enveloppe,
vitesse médiane, queues de décélération et de rotation) — un plancher n'affirme aucun
réalisme, il rend visible la régression. `ml/tests/test_gate.py` (3 tests) vérifie que
le référentiel commit satisfait les 15 clauses **et** que la porte rompt quand on
dégrade l'enveloppe ou les appuis dans un rapport.
