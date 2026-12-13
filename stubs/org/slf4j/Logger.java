package org.slf4j;
public class Logger {
    public boolean isInfoEnabled() { return false; }
    public void error(String m, Object... a) {}
    public void info(String m, Object... a) {}
    public void warn(String m, Object... a) {}
    public void debug(String m, Object... a) {}
}
