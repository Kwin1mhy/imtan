/* กฎธุรกิจทุกข้อที่ขึ้นกับสถานะข้อมูลอยู่ในไฟล์นี้
   รหัส BR อ้างอิงเอกสาร Requirement Specification
   ลำดับการล็อก: ร้าน แล้วจึงนักศึกษา แล้วจึงออเดอร์ */
CREATE OR ALTER PROCEDURE dbo.usp_LogEvent @OrderId INT, @Status VARCHAR(10) AS
BEGIN
    SET NOCOUNT ON;
    INSERT dbo.OrderEvents (EventId, OrderId, Status, At) VALUES (NEXT VALUE FOR dbo.SeqEvent, @OrderId, @Status, dbo.fnNow());
END
GO
/* BR-01 ถึง BR-07: @Items เป็น JSON เช่น [{"menuId":1,"qty":2}] */
CREATE OR ALTER PROCEDURE dbo.usp_PlaceOrder @ActorId INT, @ShopId INT, @Slot VARCHAR(5), @Items NVARCHAR(MAX) AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @Pick TABLE (MenuId INT PRIMARY KEY, Qty INT NOT NULL);
    INSERT @Pick SELECT menuId, qty FROM OPENJSON(@Items) WITH (menuId INT, qty INT);
    BEGIN TRAN;
        DECLARE @SlotStart TIME(0) = @Slot, @Today DATE = dbo.fnToday(), @Now TIME(0) = dbo.fnNow(), @Open BIT, @Cap INT, @Prep INT, @Active INT, @Dishes INT, @Booked INT, @Total DECIMAL(8,2), @Message NVARCHAR(200);
        /* ล็อกร้านไว้จนจบ คนที่สั่งร้านเดียวกันพร้อมกันจึงต่อแถวกันนับที่ว่าง */
        SELECT @Open = IsOpen, @Cap = Capacity, @Prep = PrepMinutes FROM dbo.Shops WITH (UPDLOCK, HOLDLOCK) WHERE ShopId = @ShopId;
        IF @Open IS NULL THROW 50001, N'ไม่พบร้านนี้', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.Students WITH (UPDLOCK, HOLDLOCK) WHERE StudentId = @ActorId) THROW 50001, N'ไม่พบนักศึกษาคนนี้', 1;
        IF @Open = 0 THROW 50002, N'ร้านนี้หยุดรับออเดอร์แล้ว', 1;
        IF EXISTS (SELECT 1 FROM @Pick p LEFT JOIN dbo.Menus m ON m.MenuId = p.MenuId AND m.ShopId = @ShopId WHERE m.MenuId IS NULL) THROW 50003, N'ออเดอร์หนึ่งต้องเป็นเมนูของร้านเดียว', 1;
        IF EXISTS (SELECT 1 FROM @Pick p JOIN dbo.Menus m ON m.MenuId = p.MenuId WHERE m.IsAvailable = 0) THROW 50004, N'มีเมนูที่เพิ่งหมด เลือกใหม่อีกครั้ง', 1;
        IF DATEDIFF(MINUTE, @Now, @SlotStart) < @Prep THROW 50005, N'รอบนี้ทำไม่ทันแล้ว เลือกรอบถัดไป', 1;
        SELECT @Active = COUNT(*) FROM dbo.Orders WHERE StudentId = @ActorId AND ServiceDate = @Today AND Status IN ('QUEUED','COOKING','READY');
        IF @Active >= 3 THROW 50006, N'มีออเดอร์ที่ยังไม่ได้รับ 3 รายการแล้ว', 1;
        SELECT @Dishes = SUM(p.Qty), @Total = SUM(p.Qty * m.Price) FROM @Pick p JOIN dbo.Menus m ON m.MenuId = p.MenuId;
        SELECT @Booked = COALESCE(SUM(Booked), 0) FROM dbo.vSlotLoad WHERE ServiceDate = @Today AND ShopId = @ShopId AND SlotStart = @SlotStart;
        IF @Booked + @Dishes > @Cap
        BEGIN
            SET @Message = CONCAT(N'รอบ ', @Slot, N' เหลือ ', CASE WHEN @Cap > @Booked THEN @Cap - @Booked ELSE 0 END, N' จาน');
            THROW 50007, @Message, 1;
        END

        DECLARE @Id INT = NEXT VALUE FOR dbo.SeqOrder;
        INSERT dbo.Orders (OrderId, ServiceDate, ShopId, StudentId, QueueNo, SlotStart, Dishes, Total, Status)
        SELECT @Id, @Today, @ShopId, @ActorId, COALESCE(MAX(QueueNo), 0) + 1, @SlotStart, @Dishes, @Total, 'QUEUED'
        FROM dbo.Orders WHERE ServiceDate = @Today AND ShopId = @ShopId;
        INSERT dbo.OrderItems (OrderId, MenuId, MenuName, Price, Qty)
        SELECT @Id, m.MenuId, m.Name, m.Price, p.Qty FROM @Pick p JOIN dbo.Menus m ON m.MenuId = p.MenuId;
        EXEC dbo.usp_LogEvent @Id, 'QUEUED';
    COMMIT;
END
GO
/* BR-08 */
CREATE OR ALTER PROCEDURE dbo.usp_CancelOrder @ActorId INT, @OrderId INT AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        DECLARE @Status VARCHAR(10), @Owner INT;
        SELECT @Status = Status, @Owner = StudentId FROM dbo.Orders WITH (UPDLOCK, HOLDLOCK) WHERE OrderId = @OrderId;
        IF @Owner IS NULL OR @Owner <> @ActorId THROW 50001, N'ไม่พบออเดอร์นี้ในรายการของคุณ', 1;
        IF @Status <> 'QUEUED' THROW 50008, N'ร้านเริ่มทำแล้ว ยกเลิกไม่ได้', 1;
        UPDATE dbo.Orders SET Status = 'CANCELLED' WHERE OrderId = @OrderId;
        EXEC dbo.usp_LogEvent @OrderId, 'CANCELLED';
    COMMIT;
END
GO
/* BR-09 และ BR-10 */
CREATE OR ALTER PROCEDURE dbo.usp_MoveOrder @ActorId INT, @OrderId INT, @To VARCHAR(10) AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        DECLARE @Status VARCHAR(10), @Shop INT, @Slot TIME(0);
        SELECT @Status = Status, @Shop = ShopId, @Slot = SlotStart FROM dbo.Orders WITH (UPDLOCK, HOLDLOCK) WHERE OrderId = @OrderId;
        IF @Shop IS NULL OR @Shop <> @ActorId THROW 50001, N'ไม่พบออเดอร์นี้ในร้านของคุณ', 1;
        IF NOT ((@Status = 'QUEUED' AND @To = 'COOKING') OR (@Status = 'COOKING' AND @To = 'READY') OR (@Status = 'READY' AND @To IN ('DONE','NO_SHOW')))
            THROW 50009, N'ออเดอร์นี้เปลี่ยนสถานะไปแล้ว', 1;
        IF @To = 'NO_SHOW' AND DATEDIFF(MINUTE, @Slot, dbo.fnNow()) < 25 THROW 50010, N'ต้องรอให้เลยรอบรับไป 15 นาทีก่อน', 1;
        UPDATE dbo.Orders SET Status = @To WHERE OrderId = @OrderId;
        EXEC dbo.usp_LogEvent @OrderId, @To;
    COMMIT;
END
GO
CREATE OR ALTER PROCEDURE dbo.usp_SetMenu @ActorId INT, @MenuId INT, @Available BIT AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    UPDATE dbo.Menus SET IsAvailable = @Available WHERE MenuId = @MenuId AND ShopId = @ActorId;
    IF @@ROWCOUNT = 0 THROW 50001, N'ไม่พบเมนูนี้ในร้านของคุณ', 1;
END
GO
CREATE OR ALTER PROCEDURE dbo.usp_SetOpen @ActorId INT, @Open BIT AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    UPDATE dbo.Shops SET IsOpen = @Open WHERE ShopId = @ActorId;
    IF @@ROWCOUNT = 0 THROW 50001, N'ไม่พบร้านนี้', 1;
END
GO
/* BR-11 */
CREATE OR ALTER PROCEDURE dbo.usp_SetCapacity @ActorId INT, @ShopId INT, @Capacity INT AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        DECLARE @Peak INT, @Message NVARCHAR(200);
        IF NOT EXISTS (SELECT 1 FROM dbo.Shops WITH (UPDLOCK, HOLDLOCK) WHERE ShopId = @ShopId) THROW 50001, N'ไม่พบร้านนี้', 1;
        SELECT @Peak = COALESCE(MAX(Booked), 0) FROM dbo.vSlotLoad WHERE ServiceDate = dbo.fnToday() AND ShopId = @ShopId AND SlotStart >= dbo.fnNow();
        IF @Capacity < @Peak
        BEGIN
            SET @Message = CONCAT(N'มีรอบที่จองไปแล้ว ', @Peak, N' จาน ลดต่ำกว่านี้ไม่ได้');
            THROW 50011, @Message, 1;
        END
        UPDATE dbo.Shops SET Capacity = @Capacity WHERE ShopId = @ShopId;
    COMMIT;
END
GO
/* BR-12 */
CREATE OR ALTER PROCEDURE dbo.usp_SetClock @ActorId INT, @Time VARCHAR(5) AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    UPDATE dbo.ServiceClock SET SimTime = @Time WHERE SimTime < CAST(@Time AS TIME(0));
    IF @@ROWCOUNT = 0 THROW 50012, N'นาฬิกาจำลองเดินหน้าได้อย่างเดียว', 1;
END
GO
CREATE OR ALTER PROCEDURE dbo.usp_GetState AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @Today DATE = dbo.fnToday();
    SELECT CONVERT(CHAR(10), @Today, 23) AS date, CONVERT(CHAR(5), dbo.fnNow(), 108) AS time, CAST(CASE WHEN SimTime IS NULL THEN 0 ELSE 1 END AS BIT) AS simulated FROM dbo.ServiceClock;
    SELECT StudentId AS id, Name AS name FROM dbo.Students ORDER BY StudentId;
    SELECT ShopId AS id, Name AS name, Prefix AS prefix, Kind AS kind, Capacity AS capacity, PrepMinutes AS prep, IsOpen AS isOpen FROM dbo.Shops ORDER BY ShopId;
    SELECT MenuId AS id, ShopId AS shopId, Name AS name, Price AS price, IsAvailable AS available FROM dbo.Menus ORDER BY MenuId;
    SELECT o.OrderId AS id, o.ShopId AS shopId, o.StudentId AS studentId, CONCAT(s.Prefix, FORMAT(o.QueueNo, '000')) AS queue,
           CONVERT(CHAR(5), o.SlotStart, 108) AS slot, o.Dishes AS dishes, o.Total AS total, o.Status AS status
    FROM dbo.Orders o JOIN dbo.Shops s ON s.ShopId = o.ShopId WHERE o.ServiceDate = @Today ORDER BY o.OrderId;
    SELECT i.OrderId AS orderId, i.MenuId AS menuId, i.MenuName AS name, i.Price AS price, i.Qty AS qty
    FROM dbo.OrderItems i JOIN dbo.Orders o ON o.OrderId = i.OrderId WHERE o.ServiceDate = @Today ORDER BY i.OrderId, i.MenuId;
    SELECT e.EventId AS id, e.OrderId AS orderId, e.Status AS status, CONVERT(CHAR(5), e.At, 108) AS at
    FROM dbo.OrderEvents e JOIN dbo.Orders o ON o.OrderId = e.OrderId WHERE o.ServiceDate = @Today ORDER BY e.EventId;
END
GO
/* ล้างแล้วใส่ข้อมูลตัวอย่างจาก JSON (ใช้ชุดเดียวกับเดโมบนเว็บ) */
CREATE OR ALTER PROCEDURE dbo.usp_LoadSample @Json NVARCHAR(MAX) AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        DELETE dbo.OrderEvents; DELETE dbo.OrderItems; DELETE dbo.Orders; DELETE dbo.Menus; DELETE dbo.Shops; DELETE dbo.Students; DELETE dbo.ServiceClock;
        INSERT dbo.ServiceClock SELECT 1, JSON_VALUE(@Json, '$.clock.date'), JSON_VALUE(@Json, '$.clock.time');
        INSERT dbo.Students SELECT * FROM OPENJSON(@Json, '$.students') WITH (id INT, name NVARCHAR(80));
        INSERT dbo.Shops SELECT * FROM OPENJSON(@Json, '$.shops') WITH (id INT, name NVARCHAR(80), prefix CHAR(1), kind VARCHAR(10), capacity INT, prep INT, isOpen BIT);
        INSERT dbo.Menus SELECT * FROM OPENJSON(@Json, '$.menus') WITH (id INT, shopId INT, name NVARCHAR(80), price DECIMAL(8,2), available BIT);
        INSERT dbo.Orders SELECT id, JSON_VALUE(@Json, '$.clock.date'), shopId, studentId, CAST(SUBSTRING(queue, 2, 9) AS INT), slot, dishes, total, status
        FROM OPENJSON(@Json, '$.orders') WITH (id INT, shopId INT, studentId INT, queue VARCHAR(10), slot TIME(0), dishes INT, total DECIMAL(8,2), status VARCHAR(10));
        INSERT dbo.OrderItems SELECT * FROM OPENJSON(@Json, '$.items') WITH (orderId INT, menuId INT, name NVARCHAR(80), price DECIMAL(8,2), qty INT);
        INSERT dbo.OrderEvents SELECT * FROM OPENJSON(@Json, '$.events') WITH (id INT, orderId INT, status VARCHAR(10), at TIME(0));
        DECLARE @Sql NVARCHAR(MAX) = CONCAT(
            N'ALTER SEQUENCE dbo.SeqOrder RESTART WITH ', (SELECT COALESCE(MAX(OrderId), 0) + 1 FROM dbo.Orders),
            N'; ALTER SEQUENCE dbo.SeqEvent RESTART WITH ', (SELECT COALESCE(MAX(EventId), 0) + 1 FROM dbo.OrderEvents));
        EXEC sp_executesql @Sql;
    COMMIT;
END
GO
