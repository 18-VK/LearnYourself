# SQL Server Complete Tutorial Exercise

This is a single end-to-end practice lab for the SQL Tutorial. Use SQL Server Management Studio or Azure Data Studio and complete the modules in order. Each module builds on the previous one.

## Learning setup

Use a development database named `SQLPractice`. The administrator steps require permission to create a database and server login.

```sql
USE master;

IF DB_ID('SQLPractice') IS NULL
    CREATE DATABASE SQLPractice;
GO

USE SQLPractice;
GO
```

Create each object in the `dbo` schema unless a task says otherwise.

## Module 1: Database, schemas, and security

### Tasks

1. Create a login named `SQLPracticeUser` with a strong password.
2. Create a database user named `SQLPracticeUser` mapped to that login.
3. Set `dbo` as the user's default schema.
4. Create a schema named `app`.
5. Create a database role named `app_readers`.
6. Add `SQLPracticeUser` to `app_readers`.
7. Grant `SELECT` on the `app` schema to `app_readers`.

Use the server-level part only in `master`:

```sql
USE master;
CREATE LOGIN [SQLPracticeUser] WITH PASSWORD = 'Use-A-Strong-Password-Here!1';
GO
```

Complete the remaining commands in `SQLPractice`.

### Check

- A login is created at server level, but a database user is created at database level.
- The login and user have the same name, but they are separate principals.
- `sys.database_principals` contains the database user.
- `sys.database_role_members` contains the role membership.

```sql
SELECT name, type_desc
FROM sys.database_principals
WHERE name IN ('SQLPracticeUser', 'app_readers');

SELECT r.name AS RoleName, m.name AS MemberName
FROM sys.database_role_members drm
JOIN sys.database_principals r ON r.principal_id = drm.role_principal_id
JOIN sys.database_principals m ON m.principal_id = drm.member_principal_id;
```

## Module 2: Data types and table design

Create these tables:

- `dbo.Departments`
- `dbo.Employees`
- `dbo.Customers`
- `dbo.Orders`
- `dbo.Accounts`
- `dbo.AuditLog`

Use appropriate SQL Server types:

- Identity or integer primary keys
- `nvarchar` for names
- `decimal(10,2)` for salaries and money
- `date` or `datetime2` for dates
- `bit` for active status
- `varbinary(max)` only when a real binary exercise is required

### `Departments`

Required columns:

- `DepartmentId` identity primary key
- `DepartmentName` unique and required

### `Employees`

Required columns:

- `EmployeeId` identity primary key
- `EmployeeName` required
- `DepartmentId` foreign key to `Departments`
- `Salary` required and greater than zero
- `ManagerId` optional foreign key to `Employees`
- `HireDate` required
- `IsActive` required with a default of `1`

### `Customers`

Required columns:

- `CustomerId` identity primary key
- `CustomerName` required
- `Email` unique and required
- `CreatedDate` default to the current date and time

### `Orders`

Required columns:

- `OrderId` identity primary key
- `CustomerId` foreign key to `Customers`
- `EmployeeId` optional foreign key to `Employees`
- `OrderDate` required
- `Amount` greater than zero
- `Status` required

### `Accounts`

Required columns:

- `AccountId` identity primary key
- `CustomerId` foreign key to `Customers`
- `Balance` default `0`

### `AuditLog`

Required columns:

- `AuditId` identity primary key
- `TableName` required
- `ActionName` required
- `ChangedAt` default to the current date and time
- `Details` nullable

Do not add any data until all constraints have been created successfully.

## Module 3: ALTER TABLE

Practice each operation:

1. Add `PhoneNumber` to `Customers`.
2. Modify `PhoneNumber` to support 20 characters.
3. Add a default constraint to `Orders.Status`.
4. Add a unique constraint to `Customers.PhoneNumber`.
5. Add a check constraint limiting `Orders.Status` to:
   - `Pending`
   - `Paid`
   - `Shipped`
   - `Cancelled`
6. Add a foreign key if it was not included in the original `CREATE TABLE` script.

For each constraint, give it an explicit name such as:

```sql
ALTER TABLE dbo.Employees
ADD CONSTRAINT CK_Employees_Salary_Positive
CHECK (Salary > 0);
```

## Module 4: INSERT, UPDATE, and DELETE

Insert at least:

- 4 departments: IT, HR, Finance, Sales
- 8 employees
- 5 customers
- 10 orders
- 3 accounts

Each department must contain at least one employee. At least:

- One manager manages another employee.
- One employee is inactive.
- One customer has no orders.
- One order references no employee.
- One order is `Cancelled`.

Practice these operations:

1. Insert a department and its employees.
2. Update one employee's salary by 10 percent.
3. Update all inactive employees' status to active, then reverse the change.
4. Update order status using `CASE`.
5. Delete one cancelled order.
6. Attempt a delete that violates a foreign key and explain the error.
7. Demonstrate `TRUNCATE TABLE` only on a disposable table.

Use `TRUNCATE TABLE` only for practice tables that have no foreign-key dependencies.

## Module 5: SELECT filtering and aggregation

Write one query for each task:

1. Select all active employees with their department names.
2. Find employees with salaries from 50,000 to 70,000.
3. Find employees whose name starts with `A`.
4. Find employees whose department is IT or HR.
5. Find employees with a null `ManagerId`.
6. Find the top 3 highest-paid employees.
7. Sort employees by salary descending and name ascending.
8. Count employees in each department.
9. Find departments whose average salary is above 55,000.
10. Find the most recent 5 orders.
11. Count orders by status.
12. Find customers whose total order amount exceeds 1000.

Use `WHERE`, `ORDER BY`, `TOP`, `BETWEEN`, `IN`, `LIKE`, `IS NULL`, `GROUP BY`, and `HAVING`.

## Module 6: CASE and IIF

Create a salary band column:

- Below 40,000: `Junior`
- From 40,000 through 59,999: `Mid`
- From 60,000 through 79,999: `Senior`
- 80,000 or more: `Lead`

Create an order risk column:

- `Cancelled`: `At Risk`
- `Pending`: `Awaiting Payment`
- Every other status: `Normal`

Create a query that uses `IIF` to show whether an employee earns above the overall average salary.

Explain why `CASE` is generally more readable for multiple conditions.

## Module 7: Joins

Write one query for each join type:

1. `INNER JOIN` employees and departments.
2. `LEFT JOIN` all customers and their orders.
3. `RIGHT JOIN` employees and departments.
4. `FULL OUTER JOIN` customers and accounts.
5. `CROSS JOIN` all departments with all statuses.

Use `CROSS JOIN` carefully. It should produce one row per department/status combination.

Find:

- Customers without orders.
- Customers with at least one `Paid` order.
- Employees with no direct reports.
- Orphaned order data, if you create a customer ID that does not exist in `Customers`.

Rewrite at least one `RIGHT JOIN` as a `LEFT JOIN` by swapping table order.

## Module 8: Subqueries

Write each of these using a subquery:

1. Employees earning more than the average salary.
2. Employees in departments whose name is `IT` or `Finance`.
3. Employees earning more than their department average.
4. The employee with the maximum salary.
5. The second-highest salary.
6. The number of employees in each department as a computed column.
7. Customers who have placed at least one order.
8. Customers who have no orders.

Create one version using `IN`, one using `EXISTS`, and one using a correlated subquery.

Explain in comments why a join might be clearer or faster than a subquery for each query.

## Module 9: Indexes and keys

Inspect the primary keys and foreign keys in the database:

```sql
SELECT name, type_desc
FROM sys.indexes
WHERE object_id = OBJECT_ID('dbo.Orders');
```

Complete these tasks:

1. Add a clustered primary key if it is missing.
2. Add non-clustered indexes on `Employees.DepartmentId` and `Orders.CustomerId`.
3. Create a covering index for this search pattern:

```sql
SELECT EmployeeName, Salary
FROM dbo.Employees
WHERE DepartmentId = 1;
```

4. Create a composite index for employees filtered by department and ordered by salary.
5. Use `DROP INDEX` on a disposable practice index.

Explain:

- Clustered index
- Non-clustered index
- Composite index
- Covering index
- Included column
- Index maintenance cost

## Module 10: Execution plans

1. Enable actual execution plans in SSMS.
2. Run a query that filters `Employees` by `DepartmentId` without the index.
3. Run the same query after adding the index.
4. Run `SET STATISTICS IO ON` and `SET STATISTICS TIME ON`.
5. Compare logical reads and execution time.
6. Search for table scans or index scans.
7. Identify estimated versus actual row counts.
8. Remove the index and compare the plan again.

Document:

- Table scan or index scan
- Key lookup
- Seek
- Nested loops
- Hash match
- Sort
- Estimated row count
- Actual row count

Use a sufficiently large row count if the plan chooses a scan instead of a seek.

## Module 11: Window functions

Use `Employees` to write queries using:

1. `ROW_NUMBER()` for a unique employee number within each department.
2. `RANK()` for salaries across the whole company.
3. `DENSE_RANK()` for salaries within each department.
4. `PERCENT_RANK()` for employee salary percentile.
5. `FIRST_VALUE()` for the highest salary in each department.
6. `LAST_VALUE()` for the lowest salary in an explicitly defined frame.
7. `LAG()` for the previous employee salary in department order.
8. `LEAD()` for the next employee salary in department order.
9. `SUM(Salary) OVER (...)` for a running salary total.
10. `AVG(Salary) OVER (...)` for a moving average of 3 employees.

Use `PARTITION BY`, `ORDER BY`, and an explicit `ROWS` frame where needed.

## Module 12: Common Table Expressions

Write CTE-based solutions for:

1. Employees with salary above their department average.
2. Department totals and average salaries.
3. Ranked employees within each department.
4. A recursive employee-manager hierarchy.
5. A multiple-CTE query that separates data calculation from filtering.

Expected recursive output columns:

- `EmployeeId`
- `EmployeeName`
- `ManagerId`
- `HierarchyLevel`
- `HierarchyPath`

Explain why CTE scope is limited to the next query.

## Module 13: Views, functions, and procedures

### View

Create `dbo.vw_EmployeeDetails` showing:

- Employee ID
- Employee name
- Department name
- Salary
- Manager name

Filter out inactive employees.

### Scalar function

Create a scalar function that receives a salary and returns a pay band:

- Below 40,000: `Junior`
- 40,000 to 59,999: `Mid`
- 60,000 to 79,999: `Senior`
- 80,000 or more: `Lead`

### Table-valued function

Create an inline table-valued function that receives a department ID and returns that department's employees.

### Stored procedure

Create `dbo.usp_GetCustomerOrders` that receives:

- `@CustomerId int`
- `@Status nvarchar(20) = NULL`

It should return that customer's orders and optionally filter by status.

Create `dbo.usp_CreateOrder` that:

- Validates the customer exists.
- Validates the employee exists if an employee ID is supplied.
- Validates the amount is greater than zero.
- Returns an error using `THROW` for invalid input.
- Inserts the order inside a transaction.

Create `dbo.usp_AdjustSalary` that:

- Accepts an employee ID and percentage.
- Rejects zero or negative percentages.
- Uses `TRY...CATCH`.
- Returns the old salary and new salary.

## Module 14: Transactions and concurrency

Create this account balance model:

```sql
DELETE FROM dbo.Accounts;
INSERT dbo.Accounts (CustomerId, Balance)
SELECT TOP (3) CustomerId, 1000.00
FROM dbo.Customers;
```

Write a money transfer:

1. Start a transaction.
2. Check both accounts exist.
3. Check the source has enough balance.
4. Debit the source account.
5. Credit the target account.
6. Commit if all checks succeed.
7. Rollback if any check fails.

Use `TRY...CATCH` with `XACT_STATE()`.

Then demonstrate:

- Dirty read protection with `READ COMMITTED`.
- A non-repeatable read and why `REPEATABLE READ` prevents it.
- A phantom read and why `SERIALIZABLE` prevents it.
- `COMMIT` saving changes.
- `ROLLBACK` cancelling changes.

Use separate SSMS query windows labeled Transaction A and Transaction B.

## Module 15: Permissions and role verification

After creating `SQLPracticeUser`:

1. Grant `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `dbo.Customers`.
2. Add the user to `db_datareader` and `db_datawriter`.
3. Grant `EXECUTE` on `dbo.usp_GetCustomerOrders`.
4. Deny `DELETE` on `dbo.Customers`.
5. Test the effective permission using `EXECUTE AS USER`.
6. Revoke the deny.
7. Test the permissions again.

Record:

- Direct grants
- Direct denies
- Database role memberships
- Effective database permissions
- Effective object permissions

Useful catalog views:

```sql
SELECT *
FROM sys.database_permissions
WHERE grantee_principal_id = USER_ID('SQLPracticeUser');

SELECT r.name AS RoleName
FROM sys.database_role_members rm
JOIN sys.database_principals r
  ON r.principal_id = rm.role_principal_id
WHERE rm.member_principal_id = USER_ID('SQLPracticeUser');
```

Remember: `DENY` overrides `GRANT`, while `REVOKE` removes an existing grant or deny.

## Module 16: Data validation and final review

Write validation queries that answer:

1. Do all employees belong to a department?
2. Do all orders belong to a customer?
3. Do all order amounts meet the check constraint?
4. Are there duplicate customer emails?
5. Are there duplicate department names?
6. Do inactive employees have recent orders?
7. Do all accounts belong to valid customers?
8. Does every employee manager exist as an employee?

## Final project: Reporting dashboard

Create a set of queries that answers these business questions:

1. Top 5 departments by total employee salary.
2. Top 5 customers by total order amount.
3. Monthly order totals.
4. Count of each order status.
5. Employees earning above their department average.
6. Company salary total and average.
7. Customers who have spent more than the overall customer average.
8. A paginated employee result with 10 rows per page.

Expose the reporting data through:

- 1 view
- 1 inline table-valued function
- 1 stored procedure
- 1 CTE
- At least 3 window-function queries

## Completion checklist

- I can create and alter SQL Server databases, schemas, and tables.
- I can choose appropriate data types and constraints.
- I can use CRUD, filtering, sorting, grouping, and CASE expressions.
- I can choose and explain the correct join.
- I can use single-row, multi-row, and correlated subqueries.
- I can create and inspect indexes.
- I can read actual execution plans and statistics.
- I can rank, compare, and aggregate rows with window functions.
- I can simplify queries with CTEs, including recursive CTEs.
- I can create and execute views, functions, and procedures.
- I can protect multi-step changes with transactions.
- I can explain ACID and common concurrency anomalies.
- I can manage logins, users, roles, grants, denies, and revokes.
