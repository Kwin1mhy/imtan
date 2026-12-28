CREATE OR ALTER FUNCTION dbo.fnRealNow() RETURNS DATETIME2(0) AS
BEGIN
    RETURN CAST(SYSUTCDATETIME() AT TIME ZONE 'UTC' AT TIME ZONE 'SE Asia Standard Time' AS DATETIME2(0));
END
GO
CREATE OR ALTER FUNCTION dbo.fnToday() RETURNS DATE AS
BEGIN
    RETURN (SELECT CASE WHEN SimTime IS NULL THEN CAST(dbo.fnRealNow() AS DATE) ELSE ServiceDate END FROM dbo.ServiceClock);
END
GO
/* ตัดวินาทีทิ้ง เพราะรอบรับนับเป็นนาที */
CREATE OR ALTER FUNCTION dbo.fnNow() RETURNS TIME(0) AS
BEGIN
    RETURN (SELECT COALESCE(SimTime, CAST(CONVERT(CHAR(5), dbo.fnRealNow(), 108) AS TIME(0))) FROM dbo.ServiceClock);
END
GO
/* จำนวนจานที่จองแล้วของแต่ละร้านในแต่ละรอบ ออเดอร์ที่ยกเลิกคืนที่ว่างให้คนอื่น */
CREATE OR ALTER VIEW dbo.vSlotLoad AS
SELECT   o.ServiceDate, o.ShopId, o.SlotStart, SUM(o.Dishes) AS Booked, COUNT(*) AS Orders
FROM     dbo.Orders o
WHERE    o.Status <> 'CANCELLED'
GROUP BY o.ServiceDate, o.ShopId, o.SlotStart;
GO
