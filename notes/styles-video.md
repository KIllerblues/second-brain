# Styles vidéo validés par Sylvain

## « Poster bold » (v1 Immo Expérience) — à réutiliser pour les pubs Spintro
Validé le 2026-12-11 : reprend exactement le style du site Spintro.
- Format vertical 1080x1920, fonds plats colorés (jaune #FFD500, crème #F3EEE3, noir #111, bleu #2A4BFF, rouge/bordeaux), un fond par scène
- Typo : Archivo Black (titres massifs, majuscules) + Inter 800/600
- Gros chiffres en contour, titres avec surlignage « marqueur » qui se dessine, tampons qui claquent, cartes blanches avec ombre dure, chips arrondies, jauges animées
- Transition : balayage de couleur (noir puis jaune), petit souffle sonore
- Voix off FR neuronale (Piper « tom », via sherpa-onnx 1.12.x ; la 2.x n'a plus le phonémiseur)
- Pipeline : HTML piloté par render(t) -> captures Playwright en parallèle -> ffmpeg
- Ce n'est PAS le style Vox (c'était la demande initiale), mais c'est un style de pub valide.

## Style Vox (v2) — voir la vidéo v2 pour la référence
Papier texturé, documents réalistes, surligneur jaune, cercles/flèches rouges dessinés à la main, mouvements à 12 fps, léger tremblé de caméra, peu de texte à l'écran.
