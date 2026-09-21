# Deploiement et retour arriere — zengm2d

## Principes

1. **Aucune migration destructive** : le moteur n'ecrit jamais dans la
   sauvegarde ZenGM ; les ecritures passent par les fonctions existantes du
   worker (`writePlayerStats`, `writeTeamStats`, `gameSimToBoxScore`).
2. **Le modele est une donnee, pas du code** : remplacer `weights/weights.json`
   ne change pas le comportement des matchs joues avec la politique heuristique.
3. **Tout match simule est journalise** avec la version du moteur et du modele :
   un rejeu refuse explicitement un ecart de version
   (`UnreplayableMatchError`).

## Installer une nouvelle version du moteur

```bash
cd zengm2d/engine && node --test          # 0 fail attendu
node cli.ts simulate --games 20 --json    # calibrer : 17/17 stats OK
```

Puis, dans le fork :

1. remplacer `zengm2d/` par la nouvelle version (le repertoire est autonome) ;
2. relancer la suite de tests (moteur, rendu, integration) ;
3. rejouer un match enregistre (`persistence`) pour verifier le determinisme
   contre l'ancienne version — si le `simHash` change, la version du moteur doit
   etre incrementee et les matchs passes restent rejouables via l'ancienne version.

## Installer une nouvelle version du modele

```bash
cp ml/models/policy-v1/weights/weights.json  <cible>/weights.json
cp ml/models/policy-v1/metrics.json          <cible>/metrics.json
```

- Le moteur charge le JSON au demarrage du match ; en cas d'echec, il bascule
  sur `heuristic-v1` et emet `POLICY_FALLBACK` (aucune interruption).
- Conserver l'ancien fichier sous `weights/weights-<version>.json` pour le
  retour arriere.

## Retour arriere

| Situation | Procedure |
|---|---|
| Le rendu ne se lance pas | retirer `zengm2d/render/demo/dist` (le reste du jeu n'y touche pas) |
| Le modele produit des matchs aberrants | remettre `weights-<version-precedente>.json`, ou supprimer le fichier : le repli heuristique reprend |
| Un match simule a corrompu des statistiques | les deltas sont journalises (`persistence/matchStore.ts`) : rejouer le match depuis `matchId` + `seed` et appliquer les deltas opposes ; en dernier recours, restaurer la sauvegarde ZenGM (elle est toujours la source de verite) |
| Regression du moteur | revenir au `zengm2d/` precedent : le repertoire n'a aucune dependance croisee avec le coeur |

## Compatibilite de la sauvegarde

- Le format des matchs journalises est versionne (`zengm2d.matchrecord.v1`) ;
  l'ajout de champs est retrocompatible (les lecteurs ignorent les champs
  inconnus).
- Les statistiques produites utilisent les cles ZenGM existantes ; aucune cle
  de la sauvegarde n'est renommee ni supprimee.
- Aucune donnee ne quitte la machine : pas de backend, pas de compte.
