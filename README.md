# Planning contenus du mois

Planning partagé des envois Brevo et des posts Facebook / Instagram, pour plusieurs entreprises.
Tout le monde voit les mêmes données. Une modification apparaît chez les autres en 5 secondes environ.

## Plusieurs entreprises

En haut de la page, le menu **Entreprise** permet de passer d'un planning à l'autre.
Chaque entreprise a ses propres contenus et ses propres objectifs.
- **+ Entreprise** : crée un nouveau planning vide (20 au maximum).
- **Renommer** : change le nom de l'entreprise affichée.

Au premier lancement, seule « Water Leak Group » existe, avec les 38 contenus de décembre.
Un seul mot de passe donne accès à toutes les entreprises.

## Contenu du projet

- `index.html` : l'application (calendrier, liste, alertes, export CSV).
- `api/data.js` : l'API qui lit et enregistre les données dans Redis.
- `api/_seed.js` : les 38 contenus de décembre 2026, chargés automatiquement au premier lancement.

## Mise en ligne sur Vercel

1. Mets ce dossier sur GitHub (nouveau dépôt, puis envoie tous les fichiers).
2. Sur vercel.com : **Add New › Project**, choisis le dépôt, puis **Deploy**. Aucun réglage n'est nécessaire.
3. Dans le projet Vercel : onglet **Storage**, puis **Create Database**, choisis **Upstash Redis** (offre gratuite) et connecte-le à ce projet.
   Vercel ajoute tout seul les variables `KV_REST_API_URL` et `KV_REST_API_TOKEN`.
4. **Settings › Environment Variables** : ajoute `APP_PASSWORD` avec le mot de passe que ton équipe utilisera.
5. **Deployments** : sur le dernier déploiement, clique sur les trois points, puis **Redeploy**. Les variables ne s'appliquent qu'après un nouveau déploiement.
6. Ouvre l'adresse du site, tape le mot de passe : les 38 contenus sont là.

Ensuite, partage l'adresse et le mot de passe avec ton équipe.

## Bon à savoir

- Sans `APP_PASSWORD`, toute personne qui trouve l'adresse peut voir **et modifier** le planning. Mets toujours un mot de passe.
- Les données de décembre ne sont chargées qu'une fois. Pour repartir de zéro, supprime toutes les clés qui commencent par `planning:` dans la console Upstash.
- Il n'y a pas de bouton pour supprimer une entreprise, pour éviter de perdre un planning par erreur.
- Si deux personnes modifient le **même** contenu en même temps, c'est la dernière enregistrée qui gagne.
- Sans connexion, la page affiche la dernière copie et garde tes modifications pour les envoyer au retour du réseau.
