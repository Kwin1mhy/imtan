/* คำสั่ง SQL สำหรับรายงาน เปิดรันใน SSMS ได้ทีละข้อ */

-- 1) รอบไหนแน่นที่สุด เทียบจานที่จองกับกำลังทำของทุกร้าน
SELECT   l.SlotStart, SUM(l.Booked) AS Booked,
         (SELECT SUM(Capacity) FROM dbo.Shops) AS Capacity,
         CAST(100.0 * SUM(l.Booked) / (SELECT SUM(Capacity) FROM dbo.Shops) AS DECIMAL(5,1)) AS UsedPercent
FROM     dbo.vSlotLoad l
WHERE    l.ServiceDate = dbo.fnToday()
GROUP BY l.SlotStart
ORDER BY UsedPercent DESC, l.SlotStart;

-- 2) แต่ละร้านทำเสร็จก่อนถึงรอบรับกี่เปอร์เซ็นต์
SELECT   s.Name, COUNT(*) AS Finished,
         SUM(CASE WHEN e.At <= o.SlotStart THEN 1 ELSE 0 END) AS OnTime,
         CAST(100.0 * SUM(CASE WHEN e.At <= o.SlotStart THEN 1 ELSE 0 END) / COUNT(*) AS DECIMAL(5,1)) AS OnTimePercent
FROM     dbo.OrderEvents e
JOIN     dbo.Orders o ON o.OrderId = e.OrderId
JOIN     dbo.Shops s  ON s.ShopId = o.ShopId
WHERE    e.Status = 'READY' AND o.ServiceDate = dbo.fnToday()
GROUP BY s.Name
ORDER BY OnTimePercent, s.Name;

-- 3) เมนูขายดี 3 อันดับแรกของแต่ละร้าน
WITH Sold AS (
    SELECT o.ShopId, i.MenuName, SUM(i.Qty) AS Dishes,
           ROW_NUMBER() OVER (PARTITION BY o.ShopId ORDER BY SUM(i.Qty) DESC, i.MenuName) AS Place
    FROM   dbo.OrderItems i
    JOIN   dbo.Orders o ON o.OrderId = i.OrderId
    WHERE  o.Status <> 'CANCELLED' AND o.ServiceDate = dbo.fnToday()
    GROUP BY o.ShopId, i.MenuName
)
SELECT   s.Name, x.Place, x.MenuName, x.Dishes
FROM     Sold x JOIN dbo.Shops s ON s.ShopId = x.ShopId
WHERE    x.Place <= 3
ORDER BY s.Name, x.Place;

-- 4) ตรวจความถูกต้อง: ต้องไม่มีรอบไหนจองเกินกำลังทำ (ต้องไม่พบแถว)
SELECT   s.Name, l.SlotStart, l.Booked, s.Capacity
FROM     dbo.vSlotLoad l JOIN dbo.Shops s ON s.ShopId = l.ShopId
WHERE    l.ServiceDate = dbo.fnToday() AND l.Booked > s.Capacity AND l.SlotStart >= dbo.fnNow();
