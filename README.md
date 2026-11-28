# GeoFS-Radio
GeoFS Live Local Radio

An extension/userscript for **GeoFS** that automatically streams live local radio stations from the areas you are flying over in real time, inspired by *Radio Garden*.

## How it works
During your flight, the script reads your current aircraft coordinates and uses the public **Radio Browser API** to find and play live radio stations broadcasting near your position—making long-haul flights much more immersive.

## Installation (via Tampermonkey)

To use this script, you need a userscript manager installed in your browser:

1. Install the **Tampermonkey** extension for your browser ([Chrome](https://www.tampermonkey.net/), [Firefox](https://www.tampermonkey.net/), or [Edge](https://www.tampermonkey.net/)).
2. Open the script file (`nome_file.user.js`) in this repository and click on the **Raw** button (or copy the entire code).
3. Click the **Tampermonkey** icon in your browser toolbar and select **Create a new script...**
4. Delete any default template code, paste the copied script, and press **Ctrl + S** (or **File > Save**).
5. Launch [GeoFS](https://www.geo-fs.com/) and start flying—the script will activate automatically.

*(Tip: if the audio doesn't start immediately, click anywhere on the GeoFS page once, as modern browsers block auto-playing audio until you interact with the tab).*

## Credits & Disclaimer
* **Concept & Testing:** Inspired by [Radio Garden](https://radio.garden/), designed and tested during personal flights.
* **Code:** Generated with the help of **ChatGPT** and **Gemini**.
* **Radio Data:** Powered by the open [Radio Browser](https://www.radio-browser.info/) database.
* **Status (As-Is):** This script was created for personal use and works well for everyday flights. I am sharing it here in case other GeoFS pilots enjoy it, **but please note that it will not receive regular updates or active support**. Feel free to fork it and improve it!

## License
Distributed under the MIT License. See `LICENSE` for more information.
