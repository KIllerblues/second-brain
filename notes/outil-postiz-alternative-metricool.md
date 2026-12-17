# Alternative gratuite à Metricool : Postiz (en réserve, pas mis en place)

Décision du 17/12/2026 : on garde Metricool pour l'instant. Postiz est la piste si on veut s'en passer.

## L'outil
- Postiz : planificateur de posts open source (licence AGPL), auto-hébergeable.
- Édition auto-hébergée sans limite de fonctions par rapport à la version payante (d'après leur page).
- Gère Instagram, Facebook, YouTube, TikTok. Dépôt : https://github.com/gitroomhq/postiz-app. Plateformes : https://docs.postiz.com/general/platforms/overview

## Ce qu'il faut pour le mettre en place
- Un petit serveur à nous (quelques euros par mois) pour l'héberger avec Docker.
- Créer nos propres applications développeur chez Meta, Google et TikTok.
- TikTok : une application non auditée ne publie qu'en privé (5 utilisateurs max par 24 h). Il faut passer l'audit TikTok pour publier en public. Les posts faits avant l'audit restent privés.
- YouTube : les sources se contredisent sur le blocage en privé des vidéos d'une application non vérifiée. À revérifier avant de s'engager.
- Instagram : compte professionnel obligatoire, plafond de publications par jour (50 ou 100 selon les pages de Meta, à vérifier avec l'endpoint content_publishing_limit).

## Quand y revenir
- Quand le volume de publications devient régulier (plusieurs vidéos par semaine) et que le coût de Metricool pèse.
- Ce que Claude peut préparer : la configuration Docker et le guide pas à pas pour les trois comptes développeur. Claude ne peut pas héberger l'outil lui-même.

## Autres options vues
- Outils des plateformes (Meta Business Suite, YouTube Studio, TikTok Studio) : gratuits, mais programmation manuelle réseau par réseau.
- Offres gratuites d'outils type Buffer : limites à revérifier.
- Coder notre propre outil : déconseillé, mêmes audits et même serveur, pour refaire ce que Postiz fait déjà.
