# SIS operations

Use the SIS database and service credentials for the target environment. Its database is separate from Balamandian-API PostgreSQL. [Environment example](../.env.example)

## Service deployment

The Render service uses `npm ci` as its build command and `npm start` as its start command. Use the reviewed revision and confirm the linked branch before deployment. Supply either `DATABASE_URL` or the individual `DB_*` connection settings and a private `SIS_SERVICE_API_KEY`. Keep TLS certificate verification enabled for the hosted database. Use `npm run db:check` to verify the selected database with the configured connection. [Render deploys](https://render.com/docs/deploys)

## Database and catalog

[001_initial_schema.sql](../database/migrations/001_initial_schema.sql) initializes an empty database. [uob-academic-catalog.sql](../database/seeds/uob-academic-catalog.sql) is a controlled catalog input for the existing schema. The catalog operation locks its catalog tables to serialize writes and requires a role with the relevant table and sequence permissions. Review existing catalog data and select the intended connection before applying the SQL. The API uses cursor-based catalog reads through the ordinary service authentication boundary. [HTTP API](http-api.md)

## Synthetic identities and records

`npm run seed:dev` provides guarded development fixtures. [The Expo workflow](expo-seed.md) is a separate controlled operator process that provisions synthetic identities and writes encrypted manifests for handoff. Keep both manifest keys and generated files private.
