# Institutional architecture

SIS-API verifies institutional credentials and provides identity, catalog and academic data from its own PostgreSQL database. Balamandian-API presents a separate application session to Android users and uses private service authentication with SIS. Application profiles, caches and personal schedules belong to the application backend.

![Institutional identity verification and application session ownership](01-authentication-identity.svg)

[Academic integration and Scheduler diagram](11-academic-integration-scheduler.svg) · [HTTP API](../http-api.md) · [Academic endpoints](../academic-endpoints.md) · [Expo provisioning](../expo-seed.md)

The diagrams are exports from the [Balamandian system architecture and editable collection](https://github.com/alialnabulsi/Balamandian/tree/dev/Docs/architecture).
