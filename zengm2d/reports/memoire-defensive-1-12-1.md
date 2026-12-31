# La defense apprend de ce qu'elle concede (moteur 1.12.1)

Boucle fermee cote defense. Sous 1.12.0, la couverture etait deja choisie — mais seulement
d'apres une preference d'identite : la defense appliquait sa tendance pendant quarante
minutes, quel que soit le resultat. Sous 1.12.1, elle renforce ce qui lui **concede le
moins** et lache ce qui lui coûte, contre cette attaque-la.

## 1. La loi

`defensiveProfile.ts:coverageBias`, somme au tilt d'identite dans `planPossession` :

```
tilt(couverture) = identite(tid) + memoire(couverture)
memoire(couverture) = clip( (ancre_de_cette_couverture − points_concedes_ici) / 0,25 × CLIP ) × n/(n+8)
```

- l'ancre est **par couverture** (drop 1,017 / switch 1,028 / glace 1,278 pt concades par
  possession, mesures sur 60 matchs) — jamais le melange global, faute deja commise deux
  fois dans ce projet (memoire de possession, puis couverture) ;
- `COVERAGE_CLIP = 0,12` de log (≈ ×1,13 sur les cotes) ;
- credit `n/(n+8)` : deux possessions ne fondent pas un plan defensive.

## 2. Le plafond n'est pas un reglage de gout : il est tenu par un test d'attribut

Premier reglage a `CLIP = 0,30` : calibration impeccable, et pourtant **un test
documentaire rouge** —

```
passe : un etalement de talent ne fait plus exploser les balles perdues
ratio TO 20/90 = 1,06 (15,4 vs 14,5) : sur-couplage ou talent absent   [attendu > 1,1]
```

Ce test existe depuis le moteur 1.5.0, quand `pss` etait le rating le plus puissant du
moteur (ratio 2,31×) et avait ete ramene a un etalement borne mais **reel**. Or une
memoire defensive trop autoritaire comprime de nouveau cet etalement : en s'adaptant a
l'adversaire, la defense **absorbe une partie de la variance de talent** — ce sont les
balles perdues de l'equite maladroite qui diminuent le plus, donc l'effet `pss` se
reduit. Mesuree, la pente :

| `COVERAGE_CLIP` | ratio TO 20/90 | statut                                     |
| --------------- | -------------- | ------------------------------------------ |
| 0,30            | 1,06           | rouge — talent trop efface                 |
| 0,18            | 1,10           | rouge a la marge (sous le plancher de 1,1) |
| **0,12**        | **> 1,1**      | **vert**                                   |

C'est le bon sens de la contrainte : **l'autorite de l'adaptation est bornee par l'impact
des attributs**, pas l'inverse. Le plancher de 1,1 n'est pas assoupli ; le coefficient de
la loi neuve est descendu jusqu'a ce que la propriete ancienne soit preservee.

## 3. La preuve que le terme n'est pas decoratif (test de mutation)

Terminer les trois termes `+ defenceProfile.coverageBias(...)` (le reste du code intact)
fait retourner la calibration 60 matchs **au bit pres** a celle de 1.12.0 :

```
1.12.0 (sans memoire)   pts 6,82 %  poss 7,55 %  tpa 6,48 %  stl 5,44 %  tov 7,41 %  blk 1,83 %
1.12.1 a CLIP 0,12      pts 6,28 %  poss 7,71 %  ...
```

Donc le terme atteint le comportement, et son effet est mesure — pas une ecriture
d'architecte. (Verifier qu'un capteur ou un facteur peut tomber rouge est la seule
fagon de savoir qu'il compte ; un harnais qui ne peut pas echouer ne prouve rien.)

## 4. Calibration 200 matchs, moteur 1.12.1

**0/17 hors ±10 %** en heuristique, et la table n'a jamais ete aussi equilibree :

| indicateur    | 1.11.0  | 1.12.0  | 1.12.1      |
| ------------- | ------- | ------- | ----------- |
| `poss` (pire) | +9,18 % | +7,48 % | **+7,61 %** |
| `pts`         | +9,11 % | +6,21 % | +5,93 %     |
| `tov`         | +5,37 % | +5,87 % | +6,46 %     |
| `tpa`         | +2,51 % | +5,03 % | +5,39 %     |
| `stl`         | +5,20 % | +5,00 % | +5,83 %     |

Aucun indicateur a moins de 3,5 points du plafond ; aucun levier statistique n'a ete
touche pour ce palier (le seul reglage est le plafond de la loi neuve).

**Modele entraine** : toujours 4 indicateurs hors bande (`stl` −28,6 %, `tov` −16,5 %,
`blk` +17,4 %, `drb` +10,5 %), tous a l'interieur des bandes restituees a 1.12.0 — le
contrat neuronal passe sans retouche de seuil a ce palier.

## 5. Tests

`engine/tests/defensiveProfile.test.ts` passe de 8 a 11 : une couverture qui tient son
ancre recoit exactement zero renfort ; signe correct (mieux que l'ancre → renforce) ;
plafond tenu ; zero experience → zero avis ; et surtout **la loi au tirage comparee a sa
valeur analytique** sur 20 000 tirages (±0,35 pt) — pas a une borne a l'oeil. Suite
moteur **147/147**.

## 6. Reste ferme volontairement

- L'attaque ne lit toujours pas le profil (`matchupBias` calcule, teste, non consomme) :
  **v1.13.0**.
- La memoire defensive est alimentee par les points concades par possession, y compris
  les possessions finies en balle perdue (0 point). C'est ce qui a fabrique la
  compression d'etalement du §2, reglee par le plafond. Une variante plus stricte — ne
  juger une couverture que sur les possessions **finissant par un tir** — merite d'etre
  testee pour elle-meme, parce qu'elle est conceptuellement plus juste des deux cotes
  (une balle perdue n'est pas le merite du placement) ; elle n'est pas implantee ici.
- Transition, bibliotheque de systemes, RL : plus tard, dans cet ordre.

## 7. Reproduction

```bash
cd zengm2d/engine
node tools/calibrate.mjs --games 200 --policy heuristic
node --test tests/skillAttribution.test.ts    # le test qui borne l'autorite de la memoire
node --test                                    # 147
```
