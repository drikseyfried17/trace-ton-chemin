# Audit technique indépendant — Trace ton chemin
## Périmètre
Carnet tennis PWA, joueur autonome, futur coach en lecture autorisée, futur dirigeant. Préserver interface et pédagogie, saisie en deux minutes, WhatsApp, confidentialité des mineurs. Production V3.6 inchangée; développement V3.6.2 isolé. Ne jamais utiliser de données personnelles pour les tests.
## Code à examiner
sync-queue.mjs, activity-controller.mjs, activity-operation.mjs, form-operations.mjs, remote-carnet.mjs, carnet-reconstruction.mjs, legacy-conversion.mjs, legacy-migration.mjs, calendar-online-fixture.html, regression-test.mjs.
## Architecture test
IndexedDB atomic snapshot + queue; UUID par activité et opération; version attendue, suppression logique, replay idempotent, verrou par utilisateur côté SQL, Web Locks si disponible. RPC public invoker, fonctions privées definer avec auth.uid et search_path vide. RLS propriétaire; mental séparé. Archives privées JSON. Migration vide seulement, vérification multiset après import, plan de fusion sans écriture.
## Résultats
16 assertions exécutées et GitHub Actions succès; essais iPhone offline/reconnexion, restauration, modification/suppression et migration fictive confirmés. Six tables RLS, aucune lecture anon ni écriture directe authenticated. Advisor: deux tables privées sans politique intentionnellement; protection mots de passe compromis désactivée.
## Limites / risques à examiner
Pas de test concurrent réel multi-appareils ni Android; course entre contrôle file locale et import; nom ancien non transféré; fusion non implémentée; cache local non chiffré, expiration et déconnexion inter-onglets insuffisantes; registre idempotence contient payload sensible; politique de rétention/export/effacement à définir; sauvegarde mensuelle debounce; suppression récupération et invariants repos à vérifier; anciennes pages de test production; branche index non publiable car ancien backend. OTP SMTP à concevoir. Pas de garantie de sécurité complète.
## Demande aux auditeurs
Classer P0/P1/P2 avec preuve fichier/fonction, scénario reproductible, correction minimale, tests et critères de sortie. Distinguer vérifié et supposé. Priorité pertes de données, isolation comptes, concurrence, migration, sécurité mineurs. Proposer transition progressive sans écraser données ni changer design. Examiner aussi stratégie OTP, séparation dev/prod, hébergement et future autorisation coach/club. Ne pas proposer réécriture totale sans justification. Aucun secret ni donnée joueur.
