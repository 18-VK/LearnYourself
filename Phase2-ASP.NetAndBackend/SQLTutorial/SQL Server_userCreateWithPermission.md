# SQL Server: Users, Roles and Permissions

Examples use the login `DEVServerLogin` and the database `YourDatabase`.

## 1. Create the login (server level)
```sql
USE master;
CREATE LOGIN [DEVServerLogin] WITH PASSWORD = 'Use-A-Strong-Password-Here!1';
```

## 2. Create the user (database level)
```sql
USE YourDatabase;
CREATE USER [DEVServerLogin] FOR LOGIN [DEVServerLogin]
    WITH DEFAULT_SCHEMA = dbo;
```

## 3. Add roles
```sql
ALTER ROLE db_datareader ADD MEMBER [DEVServerLogin];
ALTER ROLE db_datawriter ADD MEMBER [DEVServerLogin];
```

## 4. Grant specific permissions
```sql
GRANT EXECUTE ON SCHEMA::dbo TO [DEVServerLogin];          -- run procedures
GRANT VIEW DEFINITION ON SCHEMA::dbo TO [DEVServerLogin];  -- see object code
```

| Command | Effect |
|---|---|
| `GRANT` | Gives a permission |
| `DENY` | Blocks it, and generally overrides a grant |
| `REVOKE` | Removes an earlier grant or deny |

## 5. Default roles and grants

| Principal | Default role | Default permissions |
|---|---|---|
| New login | `public` (server) | `CONNECT SQL`; `VIEW ANY DATABASE` through `public` |
| New user | `public` (database) | `CONNECT` on that database |

## 6. Common roles

| Role | Allows |
|---|---|
| `db_datareader` | Read all tables and views |
| `db_datawriter` | Insert, update, delete |
| `db_ddladmin` | Create, alter, drop objects |
| `db_owner` | Full control of the database |
| `sysadmin` (server) | Full control of the server |

## 7. How the two catalog views relate

- `sys.database_principals`: one row per user or role in the database.
- `sys.database_role_members`: one row per membership. It holds only two IDs.

Both IDs point back to `sys.database_principals.principal_id`, so you join that view **twice**: once for the role and once for the member.

```text
database_principals (role)        database_role_members        database_principals (member)
  principal_id  <---------------  role_principal_id
                                  member_principal_id  ----->  principal_id
```

It is a many-to-many relationship: a role can have many members, and a member can have many roles. A role can also be a member of another role.

Sample data (IDs are illustrative):

**sys.database_principals**

| principal_id | name | type_desc |
|---|---|---|
| 5 | DEVServerLogin | SQL_USER |
| 16390 | db_datareader | DATABASE_ROLE |
| 16391 | db_datawriter | DATABASE_ROLE |

**sys.database_role_members**

| role_principal_id | member_principal_id |
|---|---|
| 16390 | 5 |
| 16391 | 5 |

All members with their roles:
```sql
SELECT m.name AS MemberName, m.type_desc AS MemberType, r.name AS RoleName
FROM sys.database_role_members rm
JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
ORDER BY m.name, r.name;
```

`public` membership is implicit, so it does not appear in this result.

## 8. Check one user

Roles added directly:
```sql
SELECT r.name AS RoleName
FROM sys.database_role_members rm
JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
WHERE rm.member_principal_id = USER_ID('DEVServerLogin');
```

Membership of one role, including inherited:
```sql
SELECT IS_ROLEMEMBER('db_datareader', 'DEVServerLogin');  -- 1 yes, 0 no, NULL not valid
```

Direct grants and denies:
```sql
SELECT class_desc, permission_name, state_desc,
       CASE class WHEN 1 THEN OBJECT_NAME(major_id)
                  WHEN 3 THEN SCHEMA_NAME(major_id) END AS Target
FROM sys.database_permissions
WHERE grantee_principal_id = USER_ID('DEVServerLogin');
```

Effective permissions:
```sql
EXECUTE AS USER = 'DEVServerLogin';

SELECT * FROM fn_my_permissions(NULL, 'DATABASE');
SELECT * FROM fn_my_permissions('dbo.Customers', 'OBJECT');

REVERT;
```
