package com.selfsync.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class ExportNameTest {
    @Test public void keepsValidExportName() {
        assertEquals("November budget.pdf", NativeFileSavePlugin.exportName(" November budget.pdf "));
    }
    @Test public void handlesMissingOrUnsupportedCharacters() {
        assertEquals("selfsync-export.txt", NativeFileSavePlugin.exportName(null));
        assertEquals("Q4- expenses.csv", NativeFileSavePlugin.exportName("Q4: expenses.csv"));
    }
}
