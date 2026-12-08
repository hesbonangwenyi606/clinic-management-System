# Production infrastructure and browser regression

The compiled-host browser verifier was rerun with Chromium and passed all 50 milestones in 3m38.564s using fresh synthetic state and controlled provider simulation.

Fresh PostgreSQL standard integration passed 29/29 (88.631s); full integration passed 29/29 (58.462s). Live authorization passed 276 checks, including 55 confidentiality checks. Distributed Redis rate-limit verification passed across two API instances. All tests used isolated `_test` databases, authenticated disposable Redis and synthetic provider/mail transports.

The production migration image applied all 33 historical migrations to disposable databases using the dedicated migrator. Runtime grant verification passed for restricted API and worker roles. Bootstrap succeeded once, the second attempt was rejected, and the single synthetic administrator remained able to authenticate. The actual API image started read-only/non-root with the restricted API role and returned ready; the worker using the same API image reached one registered worker with Redis ready.

Normal Docker browser, production HTTPS browser and full Nginx/HTTPS edge checks were not completed. Shared Docker storage constraints prevented safely creating the required disposable production stack. The existing production overlay and edge verifier were inspected; they still need orchestration against exact candidate image digests. No test was pointed at a non-test database and no provider or patient data was used.
