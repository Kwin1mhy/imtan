/* อิ่มทัน: โครงสร้างฐานข้อมูล (SQL Server 2019 ขึ้นไป)
   คำเตือน: สคริปต์นี้ลบตารางเดิมในฐานข้อมูลนี้แล้วสร้างใหม่ */
DROP TABLE IF EXISTS dbo.OrderEvents, dbo.OrderItems, dbo.Orders, dbo.Menus, dbo.Shops, dbo.Students, dbo.ServiceClock;
DROP SEQUENCE IF EXISTS dbo.SeqOrder, dbo.SeqEvent;
GO
CREATE SEQUENCE dbo.SeqOrder AS INT START WITH 1;
CREATE SEQUENCE dbo.SeqEvent AS INT START WITH 1;
GO
/* นาฬิกาจำลองสำหรับสาธิต ถ้า SimTime เป็น NULL ระบบใช้เวลาไทยจริง */
CREATE TABLE dbo.ServiceClock (
    ClockId     TINYINT        NOT NULL CONSTRAINT PK_ServiceClock PRIMARY KEY CONSTRAINT CK_ServiceClock_One CHECK (ClockId = 1),
    ServiceDate DATE           NOT NULL,
    SimTime     TIME(0)        NULL
);
CREATE TABLE dbo.Students (
    StudentId   INT            NOT NULL CONSTRAINT PK_Students PRIMARY KEY,
    Name        NVARCHAR(80)   NOT NULL
);
CREATE TABLE dbo.Shops (
    ShopId      INT            NOT NULL CONSTRAINT PK_Shops PRIMARY KEY,
    Name        NVARCHAR(80)   NOT NULL CONSTRAINT UQ_Shops_Name UNIQUE,
    Prefix      CHAR(1)        NOT NULL CONSTRAINT UQ_Shops_Prefix UNIQUE,
    Kind        VARCHAR(10)    NOT NULL,
    Capacity    INT            NOT NULL CONSTRAINT CK_Shops_Capacity CHECK (Capacity BETWEEN 1 AND 60),
    PrepMinutes INT            NOT NULL CONSTRAINT CK_Shops_Prep CHECK (PrepMinutes BETWEEN 0 AND 60),
    IsOpen      BIT            NOT NULL
);
CREATE TABLE dbo.Menus (
    MenuId      INT            NOT NULL CONSTRAINT PK_Menus PRIMARY KEY,
    ShopId      INT            NOT NULL CONSTRAINT FK_Menus_Shop REFERENCES dbo.Shops,
    Name        NVARCHAR(80)   NOT NULL,
    Price       DECIMAL(8,2)   NOT NULL CONSTRAINT CK_Menus_Price CHECK (Price > 0),
    IsAvailable BIT            NOT NULL
);
CREATE INDEX IX_Menus_Shop ON dbo.Menus (ShopId);
CREATE TABLE dbo.Orders (
    OrderId     INT            NOT NULL CONSTRAINT PK_Orders PRIMARY KEY,
    ServiceDate DATE           NOT NULL,
    ShopId      INT            NOT NULL CONSTRAINT FK_Orders_Shop REFERENCES dbo.Shops,
    StudentId   INT            NOT NULL CONSTRAINT FK_Orders_Student REFERENCES dbo.Students,
    QueueNo     INT            NOT NULL CONSTRAINT CK_Orders_Queue CHECK (QueueNo > 0),
    SlotStart   TIME(0)        NOT NULL,
    Dishes      INT            NOT NULL CONSTRAINT CK_Orders_Dishes CHECK (Dishes BETWEEN 1 AND 10),
    Total       DECIMAL(8,2)   NOT NULL CONSTRAINT CK_Orders_Total CHECK (Total > 0),
    Status      VARCHAR(10)    NOT NULL CONSTRAINT CK_Orders_Status CHECK (Status IN ('QUEUED','COOKING','READY','DONE','CANCELLED','NO_SHOW')),
    /* เลขคิวไม่ซ้ำในร้านเดียวกันของวันเดียวกัน */
    CONSTRAINT UQ_Orders_Queue UNIQUE (ServiceDate, ShopId, QueueNo),
    /* รอบรับละ 10 นาที ตั้งแต่ 10:30 ถึง 13:50 */
    CONSTRAINT CK_Orders_Slot CHECK (SlotStart BETWEEN '10:30' AND '13:50' AND DATEPART(MINUTE, SlotStart) % 10 = 0 AND DATEPART(SECOND, SlotStart) = 0)
);
CREATE INDEX IX_Orders_Slot ON dbo.Orders (ServiceDate, ShopId, SlotStart) INCLUDE (Status, Dishes);
CREATE INDEX IX_Orders_Student ON dbo.Orders (StudentId, ServiceDate) INCLUDE (Status);
/* เก็บชื่อและราคา ณ ตอนสั่ง ถ้าร้านแก้ราคาภายหลัง ออเดอร์เดิมไม่เปลี่ยน */
CREATE TABLE dbo.OrderItems (
    OrderId     INT            NOT NULL CONSTRAINT FK_Items_Order REFERENCES dbo.Orders,
    MenuId      INT            NOT NULL CONSTRAINT FK_Items_Menu REFERENCES dbo.Menus,
    MenuName    NVARCHAR(80)   NOT NULL,
    Price       DECIMAL(8,2)   NOT NULL,
    Qty         INT            NOT NULL CONSTRAINT CK_Items_Qty CHECK (Qty BETWEEN 1 AND 10),
    CONSTRAINT PK_OrderItems PRIMARY KEY (OrderId, MenuId)
);
CREATE TABLE dbo.OrderEvents (
    EventId     INT            NOT NULL CONSTRAINT PK_OrderEvents PRIMARY KEY,
    OrderId     INT            NOT NULL CONSTRAINT FK_Events_Order REFERENCES dbo.Orders,
    Status      VARCHAR(10)    NOT NULL,
    At          TIME(0)        NOT NULL
);
CREATE INDEX IX_Events_Order ON dbo.OrderEvents (OrderId, EventId);
GO
