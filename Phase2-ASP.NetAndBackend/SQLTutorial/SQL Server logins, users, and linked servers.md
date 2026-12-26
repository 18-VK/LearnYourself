# SQL Server logins, users, and linked servers

Dec 21, 2026 · @Aman Kumar

A login lets you connect to the SQL Server instance; a database user is that login’s identity inside one database. Everyday application work (CRUD, stored procedures) needs only the database user’s permissions.

## Logins vs database users

|  | Login | Database user |
| --- | --- | --- |
| Level | Server (instance) | One database |
| Purpose | Authenticates the connection | Holds permissions inside the database |
| Created with | `CREATE LOGIN` | `CREATE USER ... FOR LOGIN` |
| Stored in | `master` | The database itself |
| Permissions via | Server roles (`sysadmin`, `dbcreator`, `securityadmin`) | Database roles (`db_datareader`, `db_datawriter`) and grants |

```sql
-- Server level
CREATE LOGIN AppLogin WITH PASSWORD = 'Strong#Pass123';

-- Database level
USE MyDb;
CREATE USER AppUser FOR LOGIN AppLogin;
ALTER ROLE db_datareader ADD MEMBER AppUser;2
ALTER ROLE db_datawriter ADD MEMBER AppUser;
```

A contained database user is the exception: it authenticates directly at the database level and needs no login.

## When server-level permissions are required

Server-level access is needed whenever an operation reaches outside a single database.

| Operation | Typical server-level requirement |
| --- | --- |
| Connect to the instance | Any login (except contained users) |
| `CREATE` / `DROP` / `RESTORE DATABASE` | `dbcreator`, `CREATE ANY DATABASE` |
| Create or alter logins, server roles | `securityadmin`, `sysadmin` |
| `sp_configure`, `RECONFIGURE`, trace flags | `sysadmin`, `ALTER SETTINGS` |
| Performance DMVs (`sys.dm_exec_requests`, `sys.dm_os_wait_stats`) | `VIEW SERVER STATE` |
| SQL Server Agent jobs, schedules, alerts | Agent roles in `msdb` |
| Linked servers and login mappings | `ALTER ANY LINKED SERVER` |
| Restore a database that does not exist yet | `sysadmin`, `dbcreator` |
| `BULK INSERT` from a file | `ADMINISTER BULK OPERATIONS`, `bulkadmin` |
| Server audits, endpoints, credentials, server triggers | Server-scoped permissions |

Cross-database queries are a related case. A database user exists in one database only, so querying a second database needs the same login mapped to a user there (or `guest` enabled, or ownership chaining).

## Connection strings

A connection string carries a login, not a database user. SQL Server authenticates the login at the instance, switches into the named database, then applies the permissions of the user mapped to that login.

```
Server=myServer;Database=MyDb;User Id=AppLogin;Password=...;TrustServerCertificate=True;
```

1. `User Id` is the server-level login.
2. `Database` (or `Initial Catalog`) is the database entered after login.
3. The mapped database user is found automatically; it is never named in the string.

If the login has no mapped user in that database and `guest` is off, the connection fails with “Cannot open database requested by the login.”

**Contained database users.** The `User Id` is a database-level user, so `Database=` is mandatory. Without it, SQL Server tries to authenticate a login against `master` and fails. On-premises SQL Server also needs the `contained database authentication` option enabled; Azure SQL Database supports it by default.

```
Server=myServer;Database=MyContainedDb;User Id=AppUser;Password=...;
```

**Windows authentication.** `Integrated Security=True` makes the Windows account (or app pool or service identity) the login, which maps to a database user in the same way.

## Linked servers

A linked server is a saved connection from one SQL Server instance to another data source, so the remote data can be queried from the local instance. It is a server-level object, so creating one needs `sysadmin` or `ALTER ANY LINKED SERVER`.

```sql
-- On Server A: register Server B
EXEC sp_addlinkedserver
    @server = 'ServerB',
    @srvproduct = '',
    @provider = 'MSOLEDBSQL',
    @datasrc = 'serverb.company.local';

-- Map a local login to a remote login
EXEC sp_addlinkedsrvlogin
    @rmtsrvname = 'ServerB',
    @useself = 'FALSE',
    @locallogin = 'AppLogin',
    @rmtuser = 'RemoteLogin',
    @rmtpassword = 'Strong#Pass123';
```

Queries use a four-part name, `Server.Database.Schema.Table`:

```sql
SELECT c.Name, o.Total
FROM dbo.Customers c
JOIN ServerB.SalesDb.dbo.Orders o ON o.CustomerId = c.Id;

-- Run the whole query on the remote side
SELECT * FROM OPENQUERY(ServerB, 'SELECT * FROM SalesDb.dbo.Orders WHERE Total > 1000');
```

The target does not have to be SQL Server: OLE DB and ODBC providers allow Oracle, MySQL, PostgreSQL, Excel and Access.

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Performance | A join with a large remote table pulls rows across the network | `OPENQUERY`, filter on the remote side |
| Security | A high-privilege remote mapping gives every user of the link that power | Map to a least-privilege remote login |
| Distributed transactions | Cross-server writes can escalate to MSDTC | Avoid cross-server writes in core logic |
| Coupling | The local database depends on the remote server being reachable | Prefer APIs, ETL or separate connections for core app logic |

## Practical takeaways for .NET apps

- **Application account:** a login mapped to a database user holding only the roles it needs (`db_datareader`, `db_datawriter`, `EXECUTE` on the schema). No server roles.
- **EF Core migrations:** `Database.Migrate()` creating the database on first run needs `dbcreator`. In production, run migrations with a separate deployment account and keep the app account limited.
- **Docker and CI:** use `sa` (a server-level login) only to bootstrap, then create the app login and user.
- **Monitoring tools:** grant `VIEW SERVER STATE` rather than full `sysadmin`.
- **Linked servers:** good for reporting, migrations and one-off cross-server queries; avoid them for core application logic.
