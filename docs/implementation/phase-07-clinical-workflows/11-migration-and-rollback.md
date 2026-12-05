# Migration and rollback

No data migration is required. All 26 historical files remain intact. The frontend reads existing explicit projections and uses existing DTO fields. Roll back by deploying the prior compatible web build. Patient data, clinical history, audit events and transaction constraints do not need to be changed.
