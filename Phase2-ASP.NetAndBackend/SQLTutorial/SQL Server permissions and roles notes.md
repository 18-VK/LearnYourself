# SQL Server permissions and roles notes

Dec 21, 2026 · @Aman Kumar

## Overview

SQL Server controls access with three statements: GRANT gives a permission, REVOKE takes a granted or denied permission away, and DENY blocks one explicitly. Each acts on a principal (who) over a securable (what).

- **Principal:** a database user, a database role, or a server login.
- **Securable:** a database, schema, table, view, column or stored procedure.
- **Permission:** SELECT, INSERT, UPDATE, DELETE, EXECUTE, ALTER, CONTROL and others.

Permissions are checked in this order: DENY wins over GRANT, and with neither, access is refused (implicit deny).

## GRANT

GRANT gives a principal one or more permissions on a securable. Grants are cumulative: a user holds every permission granted to them directly plus those granted to any role they belong to.

```sql
GRANT <permission> [, ...]
ON <securable>
TO <principal> [, ...]
[WITH GRANT OPTION];
```

```sql
-- Table level
GRANT SELECT, INSERT, UPDATE ON sales.products TO appuser;

-- Column level
GRANT SELECT ON sales.products (product_id, name) TO appuser;

-- Whole schema (covers current and future objects in it)
GRANT SELECT ON SCHEMA::sales TO appuser;

-- Stored procedure
GRANT EXECUTE ON OBJECT::sales.usp_get_orders TO appuser;

-- Database level
GRANT CREATE TABLE TO appuser;

-- Let the grantee pass the permission on
GRANT SELECT ON sales.products TO appuser WITH GRANT OPTION;
```

`WITH GRANT OPTION` gives the grantee both the permission itself and the right to grant that permission to others:

```sql
-- appuser can now execute this as a grantee with delegation rights
GRANT SELECT ON sales.products TO reportuser;
```

Removing the right to delegate does not remove `appuser`'s own `SELECT` permission:

```sql
REVOKE GRANT OPTION FOR SELECT
ON sales.products
FROM appuser
CASCADE;
```

`CASCADE` removes permissions that `appuser` passed on to other principals with `WITH GRANT OPTION`. Use it whenever those downstream grants must be removed too.

- Granting to a role gives the permission to every member of that role.
- Repeating a GRANT does no harm; granting twice does not stack.
- A schema-level grant is simpler to maintain than many table-level grants.
- Use WITH GRANT OPTION sparingly, since it lets the user hand out access.

## REVOKE

REVOKE removes a permission that was earlier granted or denied. It does not block anything by itself: it returns the principal to the neutral state, so access can still arrive through a role.

```sql
REVOKE [GRANT OPTION FOR] <permission> [, ...]
ON <securable>
FROM <principal> [, ...]
[CASCADE];
```

```sql
-- Take back one permission
REVOKE DELETE ON sales.products FROM appuser;

-- Take back a schema-wide grant
REVOKE SELECT ON SCHEMA::sales FROM appuser;

-- Remove only the right to pass the permission on
REVOKE GRANT OPTION FOR SELECT ON sales.products FROM appuser CASCADE;

-- Remove a DENY (REVOKE clears denies too)
REVOKE SELECT ON sales.products FROM appuser;
```

- REVOKE only removes what was set for that exact principal and securable. A permission inherited from a role stays until it is revoked from the role or the user leaves it.
- CASCADE is required when the principal had WITH GRANT OPTION and passed the permission on to others.

## DENY

DENY blocks a permission and overrides any GRANT for the same principal, including grants that arrive through a role. Use it for exceptions, not as the main way to restrict access.

```sql
DENY <permission> [, ...]
ON <securable>
TO <principal> [, ...]
[CASCADE];
```

```sql
-- Block deletes even if a role grants them
DENY DELETE ON sales.products TO appuser;

-- Block a sensitive column
DENY SELECT ON sales.customers (national_id) TO appuser;

-- Block everything in a schema
DENY SELECT, INSERT, UPDATE, DELETE ON SCHEMA::hr TO appuser;

-- Lift the block
REVOKE DELETE ON sales.products FROM appuser;
```

- DENY beats GRANT at the same level and across role membership.
- A column-level GRANT overrides a table-level DENY on that column, which is a documented exception.
- Members of sysadmin and the dbo user are not affected by DENY.
- Removing a DENY is done with REVOKE, not GRANT. A later GRANT replaces the deny only for that exact permission and securable.
- Fixed roles db\_denydatareader and db\_denydatawriter apply a database-wide DENY SELECT or DENY INSERT, UPDATE and DELETE to their members.

## Roles

A role is a named group of permissions. Grant permissions to the role once, then add or drop members. This is easier to audit than granting to each user.

```sql
-- Create a custom database role
CREATE ROLE sales_rw AUTHORIZATION dbo;

-- Give the role its permissions
GRANT SELECT, INSERT, UPDATE ON SCHEMA::sales TO sales_rw;

-- Add a member
ALTER ROLE sales_rw ADD MEMBER appuser;

-- Remove a member (the keyword is DROP, there is no REMOVE)
ALTER ROLE sales_rw DROP MEMBER appuser;

-- Rename the role
ALTER ROLE sales_rw WITH NAME = sales_readwrite;

-- Delete the role (it must have no members first)
DROP ROLE sales_readwrite;
```

**Fixed database roles**

| Role | What it allows |
| --- | --- |
| db\_owner | Everything in the database |
| db\_datareader | SELECT on all tables and views |
| db\_datawriter | INSERT, UPDATE, DELETE on all tables and views |
| db\_ddladmin | Run any DDL (create, alter, drop objects) |
| db\_securityadmin | Manage role membership and permissions |
| db\_accessadmin | Add or remove database access for logins |
| db\_backupoperator | Back up the database |
| db\_denydatareader | Blocks SELECT on all tables and views |
| db\_denydatawriter | Blocks INSERT, UPDATE, DELETE on all tables and views |

**Server roles** work the same way at server level, run from master:

```sql
ALTER SERVER ROLE dbcreator ADD MEMBER app_login;
ALTER SERVER ROLE dbcreator DROP MEMBER app_login;
```

- Built-in roles cannot be dropped or renamed, and their permissions cannot be changed.
- The older sp\_addrolemember and sp\_droprolemember still work but are deprecated. Prefer ALTER ROLE.
- Prefer a custom role with specific grants over db\_datareader or db\_owner when the app needs less.

## Changing permissions

There is no ALTER GRANT. Permissions change only through GRANT, REVOKE and DENY. ALTER ROLE changes a role’s members or name, and ALTER USER changes a user’s properties; neither changes permissions.

| Goal | Statement |
| --- | --- |
| Add a permission | GRANT |
| Remove a permission | REVOKE |
| Block a permission, even if inherited | DENY |
| Lift a block | REVOKE |
| Add a user to a role | ALTER ROLE ... ADD MEMBER |
| Remove a user from a role | ALTER ROLE ... DROP MEMBER |
| Rename a role | ALTER ROLE ... WITH NAME = |
| Change a user’s default schema | ALTER USER ... WITH DEFAULT\_SCHEMA = |
| Reattach a user to a login | ALTER USER ... WITH LOGIN = |
| Change a login’s password | ALTER LOGIN ... WITH PASSWORD = |

To reduce a user from SELECT, INSERT, UPDATE and DELETE down to SELECT, INSERT and UPDATE, run REVOKE DELETE. Granting the three again does not remove DELETE.

## Checking permissions and common mistakes

```sql
-- Permissions set directly on a user or role
SELECT pr.name AS principal, p.class_desc, p.permission_name,
       p.state_desc, OBJECT_NAME(p.major_id) AS object_name
FROM sys.database_permissions p
JOIN sys.database_principals pr ON pr.principal_id = p.grantee_principal_id
WHERE pr.name = 'appuser';

-- Roles a user belongs to
SELECT r.name AS role_name, m.name AS member_name
FROM sys.database_role_members rm
JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id
WHERE m.name = 'appuser';

-- Effective permissions, as the user sees them
EXECUTE AS USER = 'appuser';
SELECT * FROM fn_my_permissions('sales.products', 'OBJECT');
REVERT;
```

**Common mistakes**

- Writing ALTER GRANT. It does not exist; use GRANT, REVOKE or DENY.
- Writing REMOVE MEMBER. The correct form is ALTER ROLE ... DROP MEMBER.
- Running ADD MEMBER and DROP MEMBER back to back, which cancels the change.
- Using db\_datareader when only one schema or table is needed.
- Using DENY where REVOKE would do, then wondering why a later GRANT through a role has no effect.
- Mismatched names, such as app\_user in one script and appuser in another.
- Forgetting USE \<database> before running grants.
- Putting passwords in scripts or source control. Keep them in a secret store.

## Quick cheat sheet

```sql
-- Permissions
GRANT  SELECT, INSERT ON sales.products TO appuser;
REVOKE INSERT ON sales.products FROM appuser;
DENY   DELETE ON sales.products TO appuser;

-- Schema and database scope
GRANT SELECT ON SCHEMA::sales TO appuser;
GRANT CREATE TABLE TO appuser;

-- Roles
CREATE ROLE sales_rw;
GRANT SELECT, INSERT, UPDATE ON SCHEMA::sales TO sales_rw;
ALTER ROLE sales_rw ADD MEMBER appuser;
ALTER ROLE sales_rw DROP MEMBER appuser;
ALTER ROLE sales_rw WITH NAME = sales_readwrite;
DROP ROLE sales_readwrite;

-- Users and logins
CREATE LOGIN app_login WITH PASSWORD = '<strong-password>';
CREATE USER appuser FOR LOGIN app_login;
ALTER USER appuser WITH DEFAULT_SCHEMA = sales;
DROP USER appuser;
```

Precedence: DENY > GRANT > no entry. Least privilege: grant to a role, scope to a schema or table, avoid db\_owner.
