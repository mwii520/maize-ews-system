#!/usr/bin/env python3
"""
configure_sensors.py
====================
Sensor connection and configuration tool for the Maize Storage Early
Warning System (ESP32 node).

    "An IoT-Based Early Warning System for Maize Storage Losses:
     A Case Study of Savannah Commodities Grain Processing Plant,
     Lwanyonyi, Mukono"
     Mwiza Dorothy - S25B13/093 - B35241 - Uganda Christian University

Run it on the laptop that the ESP32 is plugged into:

    python configure_sensors.py setup        guided first-time setup
    python configure_sensors.py list         list serial ports
    python configure_sensors.py ping         check the node answers
    python configure_sensors.py selftest     test SHT3x, MQ-135 x3, relay
    python configure_sensors.py read         print one reading
    python configure_sensors.py monitor      live readings until Ctrl+C
    python configure_sensors.py wifi SSID PASS
    python configure_sensors.py backend URL
    python configure_sensors.py device NAME
    python configure_sensors.py warmup SECONDS
    python configure_sensors.py baseline     record clean-air baseline
    python configure_sensors.py flash        compile + upload firmware
    python configure_sensors.py report       print the saved setup report

Options that apply to every command:
    --port COM5     use this port instead of auto-detecting
    --baud 115200   serial baud rate
    --no-reset      do not pulse RTS/DTR when opening (no auto-reset)
"""

import argparse
import json
import os
import platform
import subprocess
import sys
import time

try:
    import serial
    from serial.tools import list_ports
except ImportError:
    sys.exit("pyserial is not installed. Run:  python -m pip install pyserial")

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
SKETCH = os.path.join(PROJECT, "firmware", "maize_ews_node")
REPORT_FILE = os.path.join(HERE, "sensor_setup_report.json")

# Windows consoles default to a legacy code page, which mangles the
# degree sign and other UTF-8 output. Force UTF-8 on both the console
# code page and the Python streams so they agree.
if os.name == "nt":
    try:
        os.system("")                    # enables ANSI escape processing
        os.system("chcp 65001 >nul")     # console code page -> UTF-8
    except Exception:
        pass
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

# USB vendor/product IDs used by the USB-serial chip on ESP32 dev boards.
KNOWN_USB = {
    (0x1A86, 0x7523): "WCH CH340",
    (0x1A86, 0x5523): "WCH CH341",
    (0x1A86, 0x55D4): "WCH CH9102",
    (0x10C4, 0xEA60): "Silicon Labs CP2102",
    (0x10C4, 0xEA70): "Silicon Labs CP210x",
    (0x0403, 0x6001): "FTDI FT232",
    (0x303A, 0x1001): "Espressif USB-Serial-JTAG",
    (0x303A, 0x0002): "Espressif USB JTAG/serial",
}

# ---------------------------------------------------------------------------
# Terminal helpers
# ---------------------------------------------------------------------------
if platform.system() == "Windows":
    import ctypes
    kernel32 = ctypes.windll.kernel32
    kernel32.SetConsoleMode(kernel32.GetStdHandle(-11), 7)


def c(text, code):
    return f"\033[{code}m{text}\033[0m" if sys.stdout.isatty() else str(text)


def ok(t):    return c("  [OK] ", "32") + t
def bad(t):   return c("  [!!] ", "31") + t
def info(t):  return c("  [..] ", "36") + t
def head(t):  return c("\n" + t, "1;36")
def warn(t):  return c("  [!] ", "33") + t


def ask(prompt, default=None, secret=False):
    suffix = f" [{default}]" if default else ""
    try:
        if secret:
            import getpass
            v = getpass.getpass(f"{prompt}{suffix}: ")
        else:
            v = input(f"{prompt}{suffix}: ").strip()
    except (EOFError, KeyboardInterrupt):
        print()
        sys.exit(1)
    return v or (default or "")


# ---------------------------------------------------------------------------
# Port discovery
# ---------------------------------------------------------------------------
def port_list():
    """Return [(device, description, vid, pid), ...] for every serial port."""
    out = []
    for p in list_ports.comports():
        out.append((p.device, p.description or "", p.vid, p.pid))
    # Fallback for platforms where list_ports finds nothing.
    if not out:
        import glob
        for d in sorted(glob.glob("/dev/ttyUSB*") + glob.glob("/dev/ttyACM*")):
            out.append((d, "unknown", None, None))
    return out


def find_port(wanted=None):
    """Pick the ESP32 port: explicit > known USB id > single port."""
    ports = port_list()
    if not ports:
        return None, "No serial ports found at all."

    if wanted:
        for dev, desc, vid, pid in ports:
            if dev.lower() == wanted.lower() or dev.upper() == wanted.upper():
                return dev, desc
        return None, f"Port '{wanted}' not found. Available: " + \
               ", ".join(p[0] for p in ports)

    # Prefer a recognised ESP32 USB-serial chip.
    for dev, desc, vid, pid in ports:
        if (vid, pid) in KNOWN_USB:
            return dev, f"{desc} ({KNOWN_USB[(vid, pid)]})"

    # Any Espressif device.
    for dev, desc, vid, pid in ports:
        if vid == 0x303A:
            return dev, f"{desc} (Espressif native USB)"

    # Windows: an unidentified COM port is still worth trying.
    if len(ports) == 1:
        return ports[0][0], ports[0][1]

    return None, ("Several ports found and none recognised as an ESP32:\n"
                  + "\n".join(f"           {d}  {q}" for d, q, _, _ in ports)
                  + "\n         Re-run with --port <name>.")


# ---------------------------------------------------------------------------
# Serial session
# ---------------------------------------------------------------------------
class Node:
    """Line-oriented conversation with the ESP32 node."""

    def __init__(self, port, baud=115200, reset=True, timeout=4.0):
        self.port = port
        self.baud = baud
        self.ser = serial.Serial()
        self.ser.port = port
        self.ser.baudrate = baud
        self.ser.timeout = timeout
        self.ser.write_timeout = timeout
        # Hold DTR/RTS de-asserted so opening the port does not by itself
        # reset the board (the classic ESP32 auto-reset surprise).
        self.ser.dtr = False
        self.ser.rts = False
        self.ser.open()
        if reset:
            self.hard_reset()
        else:
            time.sleep(0.3)
        self.drain()

    def hard_reset(self):
        """Classic ESP32 reset: EN low for 100 ms, then release."""
        try:
            self.ser.dtr = False
            self.ser.rts = True
            time.sleep(0.1)
            self.ser.rts = False
        except Exception:
            pass
        # Give the chip time to boot and print its banner.
        time.sleep(2.2)

    def drain(self):
        self.ser.reset_input_buffer()
        time.sleep(0.05)
        self.ser.reset_input_buffer()

    def send(self, line):
        self.ser.write((line + "\n").encode("utf-8", "replace"))
        self.ser.flush()

    def read_line(self, deadline):
        buf = b""
        while time.time() < deadline:
            chunk = self.ser.read(1)
            if not chunk:
                continue
            if chunk in (b"\r", b"\n"):
                if buf:
                    return buf.decode("utf-8", "replace").strip()
                continue
            buf += chunk
            if len(buf) > 8192:
                break
        return buf.decode("utf-8", "replace").strip() if buf else ""

    def command(self, line, wait=4.0, quiet=False):
        """Send a command and collect lines until the '>' prompt returns."""
        if not quiet:
            info(f"-> {line}")
        self.drain()
        self.send(line)
        deadline = time.time() + wait
        collected, prompt_seen = [], False
        while time.time() < deadline:
            ln = self.read_line(deadline)
            if not ln:
                continue
            if ln.startswith(">"):
                prompt_seen = True
                break
            collected.append(ln)
        if not quiet and collected:
            for ln in collected:
                print("   " + ln)
        return collected, prompt_seen

    def json_command(self, line, wait=4.0):
        """Send a command and return the first complete JSON object.

        Handles both single-line replies (INFO, READ) and multi-line
        replies such as TEST, whose object is spread over several lines.
        """
        lines, prompted = self.command(line, wait=wait, quiet=True)
        text = "\n".join(lines)
        start = text.find("{")
        while start != -1:
            depth, in_str, esc = 0, False, False
            for i in range(start, len(text)):
                ch = text[i]
                if esc:
                    esc = False
                    continue
                if ch == "\\":
                    esc = True
                    continue
                if ch == '"':
                    in_str = not in_str
                    continue
                if in_str:
                    continue
                if ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        try:
                            return json.loads(text[start:i + 1])
                        except json.JSONDecodeError:
                            break
            start = text.find("{", start + 1)
        return None

    def close(self):
        try:
            self.ser.close()
        except Exception:
            pass


def connect(args, reset=True):
    dev, desc = find_port(args.port)
    if not dev:
        sys.exit(bad(f"ESP32 not found: {desc}\n"
                     "         Check the USB cable (it must carry data, not "
                     "only power),\n"
                     "         try another USB port, then re-run."))
    info(f"Opening {dev} ({desc}) at {args.baud} baud")
    try:
        node = Node(dev, args.baud, reset=reset)
    except serial.SerialException as e:
        sys.exit(bad(f"Cannot open {dev}: {e}\n"
                     "         Another program may be using the port "
                     "(Arduino IDE Serial Monitor,\n"
                     "         PuTTY, miniterm). Close it and try again."))
    return node, dev, desc


def ping(node, tries=8):
    """The node prints a boot banner then '> '. Retry until it answers.
    Eight tries covers the ~15 s Wi-Fi wait the firmware may block on
    during boot while still failing fast when nothing is connected."""
    for i in range(tries):
        lines, _ = node.command("PING", wait=3.0, quiet=True)
        for ln in lines:
            if ln.startswith("PONG"):
                return True, ln
        time.sleep(0.4)
    return False, ""


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------
def cmd_list(args):
    ports = port_list()
    if not ports:
        print(bad("No serial ports found."))
        print("   Is the ESP32 plugged in? Does the cable carry data?")
        return 1
    print(head("Serial ports"))
    for dev, desc, vid, pid in ports:
        tag = KNOWN_USB.get((vid, pid))
        if vid == 0x303A:
            tag = "Espressif native USB"
        mark = c(" <-- ESP32", "32") if tag else ""
        print(f"   {dev:<12} {desc}  "
              f"[{hex(vid) if vid else '????'}:{hex(pid) if pid else '????'}]"
              + (f"  {tag}" if tag else "") + mark)
    return 0


def cmd_ping(args):
    node, dev, desc = connect(args)
    try:
        good, banner = ping(node)
        if good:
            print(ok(f"Node answering on {dev}: {banner}"))
            return 0
        print(bad(f"No PONG from {dev}."))
        print("   The port opened but the node stayed silent.")
        print("   -> Press the BOOT button on the board and re-run.")
        print("   -> Confirm the firmware is flashed (run: --flash).")
        return 1
    finally:
        node.close()


def cmd_selftest(args):
    node, dev, desc = connect(args)
    try:
        good, _ = ping(node)
        if not good:
            print(bad("Node is not answering. Flash the firmware first."))
            return 1

        print(head("Sensor self-test"))
        data = node.json_command("TEST", wait=12.0)
        if not data:
            print(bad("No JSON reply from TEST."))
            return 1

        st = data.get("selftest", data)
        rc = 0

        sht = st.get("sht3x_detect")
        print(ok("SHT3x temperature/humidity sensor detected on I2C")
              if sht else bad("SHT3x NOT detected on I2C"))
        if not sht:
            rc = 1
            print("       Check: SDA->GPIO21, SCL->GPIO22, VCC->3V3, GND->GND")

        rd = st.get("sht3x_read")
        if rd:
            print(ok(f"SHT3x reading: {st.get('temperature', 0):.2f} °C, "
                     f"{st.get('humidity', 0):.2f} % RH"))
            t = st.get("temperature", 0)
            if not -10 <= t <= 60:
                warn(f"Temperature {t:.1f} °C is outside the plausible range.")
        else:
            print(bad("SHT3x present but the read failed (CRC or wiring)."))
            rc = 1

        mq = st.get("mq135", {})
        for name, label in (("stack1", "Stack 1 (GPIO34)"),
                            ("stack2", "Stack 2 (GPIO35)"),
                            ("ref", "Reference, store air (GPIO36)")):
            v = mq.get(name, {})
            counts = v.get("counts", 0)
            volt = v.get("sensor_v", 0)
            pin = v.get("pin", "?")
            if v.get("ok"):
                print(ok(f"MQ-135 {label}: pin {pin}, {counts:.0f} counts, "
                         f"{volt:.3f} V at the sensor"))
                if counts < 50:
                    warn("Very low reading — the voltage divider or the "
                         "sensor output may be wired backwards.")
                if counts > 4000:
                    warn("Near full scale — check the 10k/20k divider; "
                         "the input may exceed 3.3 V.")
            else:
                print(bad(f"MQ-135 {label}: no signal on pin {pin}"))
                print("       Check: sensor VCC->5V, GND->GND (common with "
                      "the ESP32), output through the 10k/20k divider.")
                rc = 1

        if st.get("relay_pulsed"):
            print(ok("Relay pulsed — the fan should have clicked on for "
                     "half a second."))
            print("       If it did not click, the relay IN is on the wrong "
                  "pin or needs a 5 V supply.")

        if st.get("all_ok"):
            print(c("\n  All sensors responding.", "1;32"))
        else:
            print(c("\n  Some sensors need attention — see above.", "1;33"))
        return rc
    finally:
        node.close()


def cmd_read(args):
    node, dev, desc = connect(args)
    try:
        good, _ = ping(node)
        if not good:
            print(bad("Node is not answering. Flash the firmware first."))
            return 1
        data = node.json_command("READ", wait=5.0)
        if not data:
            print(bad("No reading returned."))
            return 1
        print(json.dumps(data, indent=2))
        return 0
    finally:
        node.close()


def cmd_monitor(args):
    node, dev, desc = connect(args)
    try:
        good, _ = ping(node)
        if not good:
            print(bad("Node is not answering. Flash the firmware first."))
            return 1
        print(head(f"Live readings from {dev} (Ctrl+C to stop)"))
        node.command("STREAM ON", wait=3.0, quiet=True)
        last = 0
        while True:
            ln = node.read_line(time.time() + 2.0)
            if not ln or not ln.startswith("{"):
                continue
            try:
                d = json.loads(ln)
            except json.JSONDecodeError:
                continue
            t = d.get("temperature")
            h = d.get("humidity")
            gs, gr = d.get("gas_stack"), d.get("gas_ref")
            fan = d.get("fan_state", 0)
            warm = d.get("warmup_s_left", 0)
            ts = time.strftime("%H:%M:%S")
            tstr = f"{t:5.1f} °C" if isinstance(t, (int, float)) else "  --.- °C"
            hstr = f"{h:5.1f} % " if isinstance(h, (int, float)) else "  --.- % "
            print(f"  {ts}  T={tstr}  H={hstr}  gas={gs}/{gr}  "
                  f"fan={'ON ' if fan else 'OFF'}  warmup={warm}s")
            if warm and time.time() - last > 15:
                last = time.time()
    except KeyboardInterrupt:
        print()
        try:
            node.command("STREAM OFF", wait=2.0, quiet=True)
        except Exception:
            pass
        return 0
    finally:
        node.close()


def _save_report(**kwargs):
    data = {}
    if os.path.exists(REPORT_FILE):
        try:
            with open(REPORT_FILE) as f:
                data = json.load(f)
        except Exception:
            data = {}
    data.update({k: v for k, v in kwargs.items() if v is not None})
    data["updated_at"] = time.strftime("%Y-%m-%d %H:%M:%S")
    with open(REPORT_FILE, "w") as f:
        json.dump(data, f, indent=2)
    return data


def cmd_wifi(args):
    node, dev, desc = connect(args)
    try:
        good, _ = ping(node)
        if not good:
            print(bad("Node is not answering."))
            return 1
        if args.clear:
            node.command("WIFI CLEAR", wait=4.0)
            _save_report(wifi_ssid=None)
            print(ok("Wi-Fi credentials cleared."))
            return 0
        if not args.ssid:
            print(bad("Usage: wifi <SSID> <password>   or   wifi --clear"))
            return 1
        node.command(f'WIFI "{args.ssid}" "{args.password or ""}"', wait=18.0)
        _save_report(wifi_ssid=args.ssid)
        print(ok(f"Wi-Fi credentials saved for SSID '{args.ssid}'."))
        return 0
    finally:
        node.close()


def cmd_backend(args):
    node, dev, desc = connect(args)
    try:
        if not ping(node)[0]:
            print(bad("Node is not answering."))
            return 1
        node.command(f"BACKEND {args.url}", wait=4.0)
        _save_report(backend=args.url)
        print(ok(f"Backend set to {args.url}"))
        return 0
    finally:
        node.close()


def cmd_device(args):
    node, dev, desc = connect(args)
    try:
        if not ping(node)[0]:
            print(bad("Node is not answering."))
            return 1
        node.command(f"DEVICE {args.name}", wait=4.0)
        _save_report(device=args.name)
        print(ok(f"Device name set to '{args.name}'"))
        return 0
    finally:
        node.close()


def cmd_warmup(args):
    node, dev, desc = connect(args)
    try:
        if not ping(node)[0]:
            print(bad("Node is not answering."))
            return 1
        node.command(f"WARMUP {args.seconds}", wait=4.0)
        print(ok(f"Warm-up started for {args.seconds} seconds "
                 f"({args.seconds / 60:.1f} minutes)."))
        print("   MQ-135 readings drift while the heater stabilises.")
        print("   Record the baseline only after this countdown finishes.")
        return 0
    finally:
        node.close()


def cmd_baseline(args):
    node, dev, desc = connect(args)
    try:
        if not ping(node)[0]:
            print(bad("Node is not answering."))
            return 1

        if args.clear:
            node.command("BASELINE CLEAR", wait=4.0)
            _save_report(baseline=None)
            print(ok("Baseline cleared."))
            return 0

        if args.show:
            d = node.json_command("BASELINE SHOW", wait=4.0)
            print(json.dumps(d, indent=2) if d else bad("No baseline stored."))
            return 0

        # Record: make sure we have several fresh samples first.
        print(info("Taking 8 samples to settle the baseline..."))
        samples = []
        deadline = time.time() + 30
        while time.time() < deadline and len(samples) < 8:
            d = node.json_command("READ", wait=5.0)
            if d and isinstance(d.get("gas_stack"), (int, float)):
                samples.append(d)
            time.sleep(1.0)

        if len(samples) < 3:
            print(bad("Could not collect enough stable samples."))
            return 1

        d = node.json_command("BASELINE SAVE", wait=4.0)
        if not d or "baseline_saved" not in d:
            print(bad("Baseline was not saved."))
            return 1

        b = d["baseline_saved"]
        print(ok("Clean-air baseline recorded and stored on the node:"))
        print(f"         stack1 = {b.get('stack1')}   "
              f"stack2 = {b.get('stack2')}   ref = {b.get('ref')}")
        _save_report(baseline=b)
        print("   This is the G_s0 and G_r0 used by the gas rule "
              "D = Gs/Gs0 - Gr/Gr0.")
        return 0
    finally:
        node.close()


def _wsl_path(win_path):
    """C:\\x\\y -> /mnt/c/x/y (for calling WSL tools from Windows)."""
    p = win_path.replace("\\", "/")
    if len(p) >= 2 and p[1] == ":":
        drive = p[0].lower()
        p = "/mnt/" + drive + p[2:]
    return p


def cmd_flash(args):
    """Compile the sketch, then upload it.

    Two paths:
      1. A local arduino-cli that can see the port (Linux/WSL with the
         board attached)  ->  arduino-cli --upload
      2. Windows, where the board is a COM port but arduino-cli runs in
         WSL  ->  compile in WSL with --export-binaries, then flash the
         image with esptool from Windows.
    """
    import shutil

    # Find a usable arduino-cli. On Windows a native .exe can upload
    # directly; otherwise we compile inside WSL and flash with esptool.
    cli = shutil.which("arduino-cli")
    if cli is None:
        for cand in (os.path.expanduser("~/.local/bin/arduino-cli"),
                     "C:\\arduino-cli\\arduino-cli.exe",
                     os.path.expandvars(r"%LOCALAPPDATA%\Arduino15\arduino-cli.exe")):
            if os.path.exists(cand):
                cli = cand
                break

    port, desc = find_port(args.port)
    if not port:
        sys.exit(bad(f"ESP32 not found: {desc}"))
    board = args.board
    on_windows = platform.system() == "Windows"
    native_cli = cli and cli.lower().endswith(".exe")

    # Path 1: a native arduino-cli that can see the port ---------------
    if cli and (not on_windows or native_cli):
        print(head(f"Compiling and uploading to {port}"))
        info(f"board = {board}")
        cmd = [cli, "compile", "--upload", "-p", port, "-b", board, SKETCH]
        info(" ".join(cmd))
        try:
            r = subprocess.run(cmd, check=False)
        except OSError as e:
            sys.exit(bad(str(e)))
        if r.returncode != 0:
            print(bad("Upload failed — see the message above."))
            return 1
        print(ok("Firmware uploaded. The node will restart automatically."))
        time.sleep(2.5)
        return 0

    # Path 2: compile inside WSL, flash from Windows with esptool -------
    wsl_cli_path = "/home/nexus/.local/bin/arduino-cli"
    sketch_wsl = _wsl_path(SKETCH)
    print(head(f"Compiling in WSL, then flashing {port} with esptool"))
    info(f"board = {board}")

    if shutil.which("wsl.exe") or os.path.exists("C:\\Windows\\System32\\wsl.exe"):
        wsl = shutil.which("wsl.exe") or "C:\\Windows\\System32\\wsl.exe"
        compile_cmd = [wsl, "-d", args.wsl_distro, "--", wsl_cli_path,
                       "compile", "--export-binaries", "-b", board, sketch_wsl]
        info(" ".join(compile_cmd))
        r = subprocess.run(compile_cmd, check=False)
        if r.returncode != 0:
            print(bad("WSL compile failed — see the message above."))
            return 1
    else:
        sys.exit(bad("No arduino-cli found locally and wsl.exe is "
                     "unavailable. Install arduino-cli first."))

    # Collect the flash image and its companions from the build tree.
    # arduino-cli exports firmware.ino.bin (+ .merged.bin) and the build
    # system also leaves bootloader/partitions/boot_app0 in the same
    # tree, prefixed with the sketch name (e.g. maize_ews_node.ino.
    # bootloader.bin), so match on suffix rather than exact name.
    merged = app = bootloader = partitions = boot_app0 = None
    for root, _dirs, files in os.walk(os.path.join(SKETCH, "build")):
        for f in files:
            low = f.lower()
            full = os.path.join(root, f)
            if low.endswith(".merged.bin"):
                merged = full
            elif low.endswith(".ino.bin"):
                app = app or full
            elif low.endswith("bootloader.bin"):
                bootloader = bootloader or full
            elif low.endswith("partitions.bin") or low == "default.bin":
                partitions = partitions or full
            elif low.endswith("boot_app0.bin"):
                boot_app0 = boot_app0 or full

    if merged is None and app is None:
        sys.exit(bad(f"No compiled image found under {SKETCH}\\build."))

    # Fallback: boot_app0 lives in the core package, reachable from
    # Windows through the \\wsl.localhost share.
    if app and not (bootloader and partitions and boot_app0):
        unc = (r"\\wsl.localhost\%s\home\nexus\.arduino15\packages\esp32"
               r"\hardware\esp32" % args.wsl_distro)
        if os.path.isdir(unc):
            for ver in sorted(os.listdir(unc)):
                part_dir = os.path.join(unc, ver, "tools", "partitions")
                cand = os.path.join(part_dir, "boot_app0.bin")
                if os.path.isfile(cand):
                    boot_app0 = boot_app0 or cand
                for sub in (os.path.join(unc, ver, "tools", "sdk", "esp32", "bin"),
                            os.path.join(unc, ver, "tools")):
                    bl = os.path.join(sub, "bootloader.bin")
                    if os.path.isfile(bl):
                        bootloader = bootloader or bl
                    pt = os.path.join(sub, "default.bin")
                    if os.path.isfile(pt):
                        partitions = partitions or pt

    py = sys.executable
    if merged:
        cmd = [py, "-m", "esptool", "--chip", "esp32", "--port", port,
               "--baud", str(args.baud_flash), "write_flash", "0x0", merged]
    else:
        if not (bootloader and partitions and boot_app0):
            missing = [n for n, v in (("bootloader.bin", bootloader),
                                      ("partitions.bin", partitions),
                                      ("boot_app0.bin", boot_app0))
                       if not v]
            sys.exit(bad("Missing from the build: " + ", ".join(missing)))
        cmd = [py, "-m", "esptool", "--chip", "esp32", "--port", port,
               "--baud", str(args.baud_flash), "write_flash",
               "0x1000", bootloader,
               "0x8000", partitions,
               "0xe000", boot_app0,
               "0x10000", app]
    info(" ".join(cmd))
    try:
        r = subprocess.run(cmd, check=False)
    except OSError as e:
        sys.exit(bad(str(e) + "\n  Install esptool:  python -m pip install esptool"))
    if r.returncode != 0:
        print(bad("Flash failed — see the message above."))
        print("   If esptool cannot connect, hold BOOT, press RESET, "
              "release BOOT, and retry.")
        return 1
    print(ok("Firmware uploaded. The node will restart automatically."))
    time.sleep(2.5)
    return 0


def cmd_setup(args):
    """Guided first-time configuration."""
    print(c("\n"
            "==========================================================\n"
            "  Maize Storage EWS - ESP32 sensor configuration\n"
            "  Savannah Commodities, Lwanyonyi, Mukono\n"
            "==========================================================",
            "1;36"))

    node, dev, desc = connect(args)
    report = {"port": dev, "board": "ESP32 DevKit WROOM-32"}
    failed = []
    try:
        # 1. communication ------------------------------------------------
        print(head("Step 1 of 7 - Communication"))
        good, banner = ping(node)
        if not good:
            print(bad("The node did not answer."))
            print("   Press the BOOT button once, wait 2 s, and re-run.")
            print("   If it still fails, flash the firmware:  --flash")
            return 1
        print(ok(f"Connected: {banner}"))

        # 2. board identity ------------------------------------------------
        print(head("Step 2 of 7 - Board identity"))
        info_node = node.json_command("INFO", wait=5.0) or {}
        report["firmware"] = info_node.get("fw")
        report["mac"] = info_node.get("mac")
        report["pins"] = info_node.get("pins")
        print(ok(f"Firmware {info_node.get('fw')} on {info_node.get('mac')}"))
        pins = info_node.get("pins", {})
        if pins:
            print(f"         SHT3x SDA=GPIO{pins.get('sda')} "
                  f"SCL=GPIO{pins.get('scl')}  |  "
                  f"MQ-135 stack1=GPIO{pins.get('mq_stack1')} "
                  f"stack2=GPIO{pins.get('mq_stack2')} "
                  f"ref=GPIO{pins.get('mq_ref')}  |  "
                  f"relay=GPIO{pins.get('relay')}")

        # 3. hardware self-test -------------------------------------------
        print(head("Step 3 of 7 - Sensor self-test"))
        st = node.json_command("TEST", wait=12.0) or {}
        st = st.get("selftest", st)
        sht_ok = st.get("sht3x_detect") and st.get("sht3x_read")
        print(ok(f"SHT3x {st.get('temperature', 0):.2f} °C / "
                 f"{st.get('humidity', 0):.2f} % RH") if sht_ok
              else bad("SHT3x not reading — check SDA/SCL/VCC/GND"))
        if not sht_ok:
            failed.append("SHT3x")

        mq = st.get("mq135", {})
        for name, label in (("stack1", "MQ-135 stack 1"),
                            ("stack2", "MQ-135 stack 2"),
                            ("ref", "MQ-135 reference")):
            v = mq.get(name, {})
            if v.get("ok"):
                print(ok(f"{label}: {v.get('counts', 0):.0f} counts "
                         f"({v.get('sensor_v', 0):.3f} V at the sensor)"))
            else:
                print(bad(f"{label}: no signal on pin {v.get('pin')}"))
                failed.append(label)

        if st.get("relay_pulsed"):
            ans = ask("Did the fan/relay click during that test? (y/n)",
                      default="y").lower()
            if ans.startswith("y"):
                print(ok("Relay confirmed working."))
            else:
                print(bad("Relay did not switch."))
                failed.append("relay")
        report["selftest_failures"] = failed

        # 4. relay polarity -------------------------------------------------
        print(head("Step 4 of 7 - Relay logic"))
        cur = info_node.get("relay_active_low")
        print(f"         Currently configured as "
              f"{'ACTIVE LOW' if cur else 'ACTIVE HIGH'}")
        ans = ask("Is the fan off right now? (y/n)", default="y").lower()
        if ans.startswith("n"):
            want = ask("Relay is inverted. Set to ACTIVE_LOW? (y/n)",
                       default="y").lower()
            if want.startswith("y"):
                node.command("RELAY ACTIVE_LOW", wait=4.0)
                print(ok("Relay set to ACTIVE LOW."))
                report["relay"] = "ACTIVE_LOW"
            else:
                node.command("RELAY ACTIVE_HIGH", wait=4.0)
                print(ok("Relay set to ACTIVE HIGH."))
                report["relay"] = "ACTIVE_HIGH"
        else:
            report["relay"] = "ACTIVE_LOW" if cur else "ACTIVE_HIGH"
            print(ok("Relay polarity already correct."))

        # 5. Wi-Fi -----------------------------------------------------------
        print(head("Step 5 of 7 - Wi-Fi"))
        ssid = ask("Wi-Fi network name (SSID)", default="") or None
        if ssid:
            pw = ask("Wi-Fi password", secret=True)
            node.command(f'WIFI "{ssid}" "{pw}"', wait=20.0)
            winfo = node.json_command("INFO", wait=5.0) or {}
            w = winfo.get("wifi", {})
            if w.get("connected"):
                print(ok(f"Connected to '{ssid}', IP {w.get('ip')}, "
                         f"RSSI {w.get('rssi')} dBm"))
                report["wifi_ssid"] = ssid
                report["ip"] = w.get("ip")
            else:
                print(warn(f"Not yet connected to '{ssid}'. The node will "
                           "keep retrying. Check the password."))
                report["wifi_ssid"] = ssid
        else:
            print(warn("Skipped. Set it later with:  wifi <SSID> <password>"))

        # 6. Backend ---------------------------------------------------------
        print(head("Step 6 of 7 - Backend address"))
        print("   The backend is the laptop running node server.js.")
        print("   Find the laptop's IPv4 with:  ipconfig   (Windows)")
        default_backend = "http://192.168.43.1:3000"
        url = ask("Backend base URL", default=default_backend)
        if url:
            node.command(f"BACKEND {url}", wait=4.0)
            print(ok(f"Backend set to {url}"))
            report["backend"] = url

        # 7. Warm-up + baseline ---------------------------------------------
        print(head("Step 7 of 7 - Warm-up and clean-air baseline"))
        print("   The MQ-135 needs its heater to stabilise before the")
        print("   clean-air reading is meaningful.")
        secs = ask("Warm-up seconds (180 for a quick check, 86400 for a "
                   "full 24 h burn-in)", default="180")
        try:
            secs_i = max(1, int(secs))
        except ValueError:
            secs_i = 180
        node.command(f"WARMUP {secs_i}", wait=4.0)
        print(ok(f"Warm-up started: {secs_i} s "
                 f"({secs_i / 3600:.2f} h)."))

        if secs_i <= 600:
            print(info("Waiting for the warm-up to finish..."))
            while True:
                d = node.json_command("WARMUP STATUS", wait=4.0) or {}
                left = d.get("warmup_s_left", 0)
                if not left:
                    break
                print(f"         {left} s remaining...", end="\r")
                time.sleep(min(10, max(1, left)))
            print()
            b = node.json_command("BASELINE SAVE", wait=4.0)
            if b and "baseline_saved" in b:
                print(ok(f"Baseline recorded: {b['baseline_saved']}"))
                report["baseline"] = b["baseline_saved"]
            else:
                print(warn("Baseline not recorded — run:  baseline"))
        else:
            print(warn("Long warm-up chosen. Record the baseline later with:"
                       "  baseline"))

        # summary ------------------------------------------------------------
        _save_report(**report)
        print(c("\n==========================================================",
                "1;36"))
        if failed:
            print(c("  Setup finished WITH FAULTS:", "1;33"))
            for f in failed:
                print(c(f"    - {f}", "1;33"))
        else:
            print(c("  Setup complete - all sensors responding.", "1;32"))
        print(f"  Report saved to {REPORT_FILE}")
        print(c("==========================================================\n",
                "1;36"))
        return 1 if failed else 0
    finally:
        node.close()


def cmd_report(args):
    if not os.path.exists(REPORT_FILE):
        print(bad("No report yet. Run:  setup"))
        return 1
    with open(REPORT_FILE) as f:
        print(json.dumps(json.load(f), indent=2))
    return 0


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(
        description="ESP32 sensor configuration for the Maize Storage EWS",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__)
    ap.add_argument("--port", help="serial port, e.g. COM5 or /dev/ttyUSB0")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--no-reset", action="store_true",
                    help="do not pulse RTS/DTR when opening the port")
    sub = ap.add_subparsers(dest="cmd")

    sub.add_parser("list", help="list serial ports")
    sub.add_parser("ping", help="check the node answers")
    sub.add_parser("selftest", help="test every sensor and the relay")
    sub.add_parser("read", help="print one reading")
    sub.add_parser("monitor", help="live readings until Ctrl+C")
    sub.add_parser("setup", help="guided first-time configuration")
    sub.add_parser("report", help="show the saved setup report")

    p = sub.add_parser("wifi", help="set Wi-Fi credentials")
    p.add_argument("ssid", nargs="?")
    p.add_argument("password", nargs="?")
    p.add_argument("--clear", action="store_true")

    p = sub.add_parser("backend", help="set the backend base URL")
    p.add_argument("url")

    p = sub.add_parser("device", help="set the device name")
    p.add_argument("name")

    p = sub.add_parser("warmup", help="start the warm-up countdown")
    p.add_argument("seconds", type=int)

    p = sub.add_parser("baseline", help="record / show / clear the baseline")
    p.add_argument("--show", action="store_true")
    p.add_argument("--clear", action="store_true")

    p = sub.add_parser("flash", help="compile and upload the firmware")
    p.add_argument("--board", default="esp32:esp32:esp32",
                   help="arduino-cli FQBN (default esp32:esp32:esp32 = "
                        "ESP32 Dev Module / WROOM-32 DevKit)")
    p.add_argument("--wsl-distro", default="Ubuntu",
                   help="WSL distro used for compiling (default Ubuntu)")
    p.add_argument("--baud-flash", type=int, default=460800,
                   help="esptool upload baud (default 460800)")

    args = ap.parse_args()
    if not args.cmd:
        ap.print_help()
        return 0

    handlers = {
        "list": cmd_list, "ping": cmd_ping, "selftest": cmd_selftest,
        "read": cmd_read, "monitor": cmd_monitor, "setup": cmd_setup,
        "report": cmd_report, "wifi": cmd_wifi, "backend": cmd_backend,
        "device": cmd_device, "warmup": cmd_warmup,
        "baseline": cmd_baseline, "flash": cmd_flash,
    }
    return handlers[args.cmd](args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nInterrupted.")
        sys.exit(130)
