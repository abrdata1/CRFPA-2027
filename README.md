# CRFPA Pilot 2027

Application web personnelle (React + TypeScript + Vite) pour organiser la préparation aux écrits du CRFPA 2027 :
semaines types A/B ou constante, suivi matière → cycle → thèmes, rappels espacés J+1/7/14/21/30 intégrés au planning,
épreuves, corrections, notes pondérées, propositions de réorganisation soumises à validation, import PDF/Excel du programme (règle F19.1).

Aucun serveur : les données restent dans le navigateur (sauvegarde automatique, export/restauration JSON).

## Publier sur GitHub Pages
1. Créez un dépôt GitHub et poussez ce dossier sur la branche `main`.
2. Dépôt → **Settings → Pages → Source : GitHub Actions**.
3. Chaque `git push` sur `main` déclenche `.github/workflows/deploy.yml` et publie le site sur `https://<utilisateur>.github.io/<dépôt>/`.

## Développement
```
npm install
npm run dev      # serveur local
npm run build    # vérification TypeScript + build
npm test         # scénarios 1 à 7 du cahier des charges + import F19.1
```

## Limites connues
- Données stockées par navigateur : pour passer d'un appareil à l'autre, utilisez Réglages → Exporter / Restaurer
  (la synchronisation automatique avec compte nécessitera un backend, p. ex. Supabase, prévu au cahier des charges).
- L'extraction PDF est heuristique (titres « Cycle N », puces, dates) : l'écran de vérification sert à corriger.
  Un fichier Excel/CSV avec colonnes Matière / Cycle / Thème / Date cours / Date épreuve / Date correction / Statut est lu de façon fiable (modèle téléchargeable dans l'onglet Import).
