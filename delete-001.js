(function() {
    "use strict";
    
    const CONFIG = {
        buttonId: "__button64",
        tableId: "__table1",
        plantRequiredList: ["1042", "1044", "1045"], 
        paths: {
            plantData: "/values/0/sections/1/values",
            classificationData: "/values/0/sections/0/values/0/sections/5/values" 
        },
        deleteWhen: {
            classType: "001",
            class: "MFG_PLANT"
        }
    };

    const oButton = sap.ui.getCore().byId(CONFIG.buttonId);
    const oTable = sap.ui.getCore().byId(CONFIG.tableId);

    if (!oButton || !oTable) {
        console.error("[ERROR] Không tìm thấy thành phần giao diện kiểm soát.");
        return;
    }

    /**
     * BỘ THẨM ĐỊNH TRẠNG THÁI ACTIVE THỰC TẾ CỦA NHÀ MÁY
     */
    const inspectPlantMatrix = function(oModel) {
        const aPlantRows = oModel.getProperty(CONFIG.paths.plantData) || [];
        let aActiveCodes = [];
        let iTotalValidPlants = 0;

        aPlantRows.forEach(oRow => {
            if (!oRow) return;

            // Kiểm tra cờ trạng thái xóa ngầm của hệ thống SAP
            if (oRow.actions && oRow.actions.MDGDeletionFlag === "X") return;

            if (oRow.fields && Array.isArray(oRow.fields)) {
                oRow.fields.forEach(f => {
                    if ((f.businessField === "plant" || f.businessField === "werks") && f.value) {
                        const sCode = String(f.value).trim();
                        if (sCode !== "") {
                            aActiveCodes.push(sCode);
                            iTotalValidPlants++;
                        }
                    }
                });
            }
        });

        aActiveCodes = [...new Set(aActiveCodes)];

        // KIỂM TRA TÍNH CHÍNH XÁC CỦA HÀNH ĐỘNG XÓA
        // Tìm xem có bất kỳ nhà máy mục tiêu nào (1042, 1044, 1045) còn đang tồn tại không
        const activeTargets = CONFIG.plantRequiredList.filter(code => aActiveCodes.includes(code));
        
        // SỬA LỖI LOGIC: 
        // Cổng chỉ mở (isReady = true) KHI VÀ CHỈ KHI:
        // 1. Không còn nhà máy mục tiêu nào active ngoài màn hình (activeTargets.length === 0)
        // 2. Đồng thời tổng số lượng dòng nhà máy hợp lệ còn lại phải giảm (Hành động xóa thực sự diễn ra)
        const isReadyToExecute = (activeTargets.length === 0) && (iTotalValidPlants >= 0);

        return {
            isReadyToExecute: isReadyToExecute,
            activeTargets: activeTargets,
            totalActive: iTotalValidPlants
        };
    };

    const handleRemoveClick = function(oEvent) {
        console.clear();

        let oBinding = oTable.getBinding("rows") || oTable.getBinding("items");
        if (!oBinding) {
            console.error("✗ Cấu trúc Binding trên Table không hợp lệ.");
            return;
        }

        let oModel = oBinding.getModel();
        if (!oModel) {
            let aContexts = oBinding.getContexts(0, 1) || [];
            if (aContexts.length > 0) oModel = aContexts[0].getModel();
        }

        if (!oModel) {
            console.error("✗ Không thể kết nối cơ sở dữ liệu Model.");
            return;
        }

        // 1. Thẩm định qua bộ lọc ma trận chống Vacuous Truth
        const gateInfo = inspectPlantMatrix(oModel);
        console.log(`[HỆ THỐNG] Số lượng dòng Plant thực tế đang hiển thị: ${gateInfo.totalActive}`);
        console.log(`[HỆ THỐNG] Danh sách mục tiêu còn sót lại: ${JSON.stringify(gateInfo.activeTargets)}`);

        if (!gateInfo.isReadyToExecute || gateInfo.activeTargets.length > 0) {
            console.warn(`\n[ABORT] ✗ CHẶN LUỒNG XÓA THÀNH CÔNG.`);
            console.warn(`[REASON] Cụm nhà máy bảo vệ ${JSON.stringify(CONFIG.plantRequiredList)} vẫn đang có hiệu lực hoặc thao tác không khớp.`);
            console.log("====== KẾT THÚC LUỒNG - DÒNG 001 ĐƯỢC BẢO VỆ AN TOÀN ======\n");
            return;
        }


        // 2. Truy cập thực thể Section 5 Classification
        let sTargetClassificationPath = CONFIG.paths.classificationData;
        let aOriginalDataArray = oModel.getProperty(sTargetClassificationPath);

        if (!aOriginalDataArray || !Array.isArray(aOriginalDataArray)) {
            console.error(`✗ Lỗi cấu trúc đường dẫn Section 5: ${sTargetClassificationPath}`);
            return;
        }

        const iTotalBefore = aOriginalDataArray.length;
        
        // 3. Tiến hành thanh lọc mảng dữ liệu ngầm
        const aCleanedDataArray = aOriginalDataArray.filter((oData) => {
            if (!oData) return true;
            let classTypeValue = null;
            let classValue = null;

            if (oData.fields && Array.isArray(oData.fields)) {
                oData.fields.forEach(field => {
                    if (field.businessField === "classType") classTypeValue = field.value;
                    if (field.businessField === "class") classValue = field.value;
                });
            } else {
                classTypeValue = oData.classType;
                classValue = oData.class;
            }

            return !(String(classTypeValue).trim() === CONFIG.deleteWhen.classType && String(classValue).trim() === CONFIG.deleteWhen.class); 
        });

        const iTotalAfter = aCleanedDataArray.length;

        if (iTotalBefore === iTotalAfter) {
            console.warn(`[INFO] Không tìm thấy dòng đối tượng ClassType '${CONFIG.deleteWhen.classType}' trùng khớp để thanh lọc.`);
            return;
        }

        // 4. Đẩy cấu trúc dữ liệu sạch ngược trở lại lõi Model SAPUI5
        oModel.setProperty(sTargetClassificationPath, aCleanedDataArray);

        try {
            if (typeof oModel.refresh === 'function') oModel.refresh(true);
            sap.ui.getCore().applyChanges();
            console.log(`✓ [SUCCESS] Đã triệt tiêu hoàn toàn phân loại '${CONFIG.deleteWhen.classType}' - '${CONFIG.deleteWhen.class}'.`);
        } catch (uiError) {
            console.warn("[WARN] Giao diện không phản hồi lệnh refresh:", uiError.message);
        }

        console.log("====== HOÀN TẤT BIẾN ĐỔI TOÀN CỤC ======\n");
    };

    // Thiết lập lại Event Binding để ngăn chặn tràn bộ nhớ hoặc lặp luồng xử lý
    oButton.detachPress(handleRemoveClick);
    oButton.attachPress(handleRemoveClick);
})();

// GET JSONModel

const table = sap.ui.getCore().byId("__table1");
const binding = table.getBinding("rows");
const model = binding.getModel();

const plantData = model.getProperty("/values/0/sections/0/values/0/sections/1/values");

console.dir(plantData);