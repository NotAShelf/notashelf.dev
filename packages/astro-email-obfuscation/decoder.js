document.addEventListener(
  "DOMContentLoaded",
  function () {
    function rot18(str) {
      return str.replace(/[a-zA-Z0-9]/g, (char) => {
        const code = char.charCodeAt(0);
        if (char >= "0" && char <= "9") {
          return String.fromCharCode(((code - 48 + 5) % 10) + 48);
        }
        const start = char <= "Z" ? 65 : 97;
        return String.fromCharCode(((code - start + 13) % 26) + start);
      });
    }

    function createEmailLink(element, email) {
      const anchor = document.createElement("a");
      anchor.href =
        "mailto:" +
        encodeURIComponent(email).replace(/%40/g, "@").replace(/%2B/g, "+");
      const label = element.querySelector(":scope > [data-astro-email-label]");
      if (label) {
        for (const address of label.querySelectorAll(
          "[data-astro-email-address]",
        )) {
          address.replaceWith(email);
        }
        anchor.append(...label.childNodes);
      } else {
        anchor.textContent = email;
      }
      const ariaLabel = element.getAttribute("data-astro-email-aria-label");
      if (ariaLabel) {
        anchor.setAttribute("aria-label", ariaLabel);
      } else if (
        !label ||
        (!anchor.textContent.trim() &&
          !anchor.querySelector('img[alt]:not([alt=""]), [aria-label]'))
      ) {
        anchor.setAttribute("aria-label", "Send email to " + email);
      }
      for (const name of ["aria-labelledby", "aria-describedby"]) {
        const value = element.getAttribute(name);
        if (value !== null) {
          anchor.setAttribute(name, value);
          element.removeAttribute(name);
        }
      }
      return anchor;
    }

    function makeInteractive(element) {
      element.classList.add("email-obfuscation-interactive");
      element.addEventListener("keydown", function (event) {
        if (
          event.target === element &&
          !element.classList.contains("email-obfuscation-revealed") &&
          (event.key === "Enter" || event.key === " ")
        ) {
          event.preventDefault();
          element.click();
        }
      });
    }

    function revealEmail(element, email, animated = true) {
      const reversed = element.classList.contains("reverse-email");
      function commit() {
        const transferFocus = document.activeElement === element;
        const anchor = createEmailLink(element, email);
        element.replaceChildren(anchor);
        element.removeAttribute("role");
        element.removeAttribute("tabindex");
        element.removeAttribute("aria-label");
        element.removeAttribute("data-astro-email-aria-label");
        if (reversed) {
          element.style.removeProperty("unicode-bidi");
          element.style.removeProperty("direction");
          element.style.removeProperty("cursor");
        }
        element.classList.remove(
          "email-obfuscation-revealing",
          "email-obfuscation-interactive",
          "email-obfuscation-confirming",
        );
        element.classList.add("email-obfuscation-revealed");
        if (transferFocus) anchor.focus();
      }

      if (animated) {
        element.classList.add("email-obfuscation-revealing");
        setTimeout(commit, 150);
      } else {
        commit();
      }
    }

    document.querySelectorAll(".rot18-email").forEach(function (element) {
      element.addEventListener("click", function () {
        const encodedEmail = this.getAttribute("data-email");
        if (encodedEmail) {
          const decodedEmail = rot18(encodedEmail);
          revealEmail(this, decodedEmail);
          this.classList.remove("rot18-email");
          this.removeAttribute("data-email");
        }
      });
      makeInteractive(element);
    });

    document.querySelectorAll(".masked-email").forEach(function (element) {
      element.addEventListener("click", function () {
        const payload = element.getAttribute("data-email-mask");
        if (!payload) return;
        let bytes;
        try {
          bytes = atob(payload);
        } catch (error) {
          if (error?.name !== "InvalidCharacterError") throw error;
          console.error(
            "Could not reveal email: invalid masked payload.",
            error,
          );
          return;
        }
        if (!bytes.length || bytes.length % 2 !== 0) return;
        const length = bytes.length / 2;
        let email = "";
        for (let i = 0; i < length; i++) {
          email += String.fromCharCode(
            bytes.charCodeAt(i) ^ bytes.charCodeAt(i + length),
          );
        }
        revealEmail(element, email);
        element.classList.remove("masked-email");
        element.removeAttribute("data-email-mask");
      });
      makeInteractive(element);
    });

    document.querySelectorAll(".js-concat-email").forEach(function (element) {
      element.addEventListener("click", function () {
        const part1 = this.getAttribute("data-p1");
        const part2 = this.getAttribute("data-p2");
        if (part1 && part2) {
          const email = part1 + "@" + part2;
          revealEmail(this, email);
          this.classList.remove("js-concat-email");
          this.removeAttribute("data-p1");
          this.removeAttribute("data-p2");
        }
      });
      makeInteractive(element);
    });

    document
      .querySelectorAll(".js-interaction-email")
      .forEach(function (element) {
        let originalChildren;
        let confirmationTimeout;

        function restoreLabel() {
          clearTimeout(confirmationTimeout);
          element.replaceChildren(...originalChildren);
          element.classList.remove("email-obfuscation-confirming");
          originalChildren = undefined;
        }

        element.addEventListener("click", function () {
          if (!originalChildren) {
            if (!this.hasAttribute("data-encoded")) return;
            originalChildren = [...this.childNodes];
            this.textContent = "Click again to confirm";
            this.classList.add("email-obfuscation-confirming");
            confirmationTimeout = setTimeout(restoreLabel, 3000);
            return;
          }

          const encodedEmail = this.getAttribute("data-encoded");
          if (!encodedEmail) return;

          let decodedEmail;
          try {
            decodedEmail = atob(encodedEmail);
          } catch (error) {
            if (error?.name !== "InvalidCharacterError") throw error;
            restoreLabel();
            console.error(
              "Could not confirm email reveal: invalid Base64 in data-encoded.",
              error,
            );
            return;
          }

          restoreLabel();
          revealEmail(this, decodedEmail);
          this.classList.remove("js-interaction-email");
          this.removeAttribute("data-encoded");
        });

        makeInteractive(element);
      });

    document.querySelectorAll(".svg-email").forEach(function (element) {
      const copyTitle = "Click to copy email to clipboard";
      let copyStatusTimeout;

      function showCopyStatus(message) {
        clearTimeout(copyStatusTimeout);
        element.setAttribute("title", message);
        copyStatusTimeout = setTimeout(() => {
          element.setAttribute("title", copyTitle);
        }, 2000);
      }

      element.addEventListener("click", function () {
        const ariaLabel = this.getAttribute("aria-label");
        if (ariaLabel && ariaLabel.startsWith("Email address: ")) {
          const email = ariaLabel.substring("Email address: ".length);
          if (navigator.clipboard) {
            navigator.clipboard.writeText(email).then(
              () => showCopyStatus("Email copied to clipboard!"),
              () => showCopyStatus("Could not copy email to clipboard"),
            );
          }
        }
      });
      element.classList.add("email-obfuscation-copyable");
      element.setAttribute("title", copyTitle);
    });

    document.querySelectorAll(".css-hidden-email").forEach(function (element) {
      element.addEventListener(
        "click",
        function () {
          const hiddenChars = this.querySelectorAll(":scope > .hidden-char");
          const placeholder = this.querySelector(":scope > .placeholder-text");

          if (hiddenChars.length > 0) {
            let email = "";
            hiddenChars.forEach((char) => {
              email += char.textContent;
              char.classList.add("email-obfuscation-char-visible");
            });

            if (placeholder) {
              placeholder.classList.add("email-obfuscation-hidden");
            }

            // After a brief moment, replace with proper email link
            setTimeout(() => {
              revealEmail(this, email, false);
              this.classList.remove("css-hidden-email");
            }, 500);
          }
        },
        { once: true },
      );
      makeInteractive(element);
    });

    document
      .querySelectorAll(".http-redirect-email")
      .forEach(function (element) {
        element.addEventListener("click", function () {
          this.classList.add("email-obfuscation-clicking");
          setTimeout(() => {
            this.classList.remove("email-obfuscation-clicking");
          }, 100);
        });
      });

    document
      .querySelectorAll(".reverse-email, .reverse-email-data")
      .forEach(function (element) {
        element.addEventListener("click", function () {
          const reversedEmail = this.getAttribute("data-reversed");
          if (reversedEmail) {
            const email = reversedEmail.split("").reverse().join("");
            revealEmail(this, email);
            this.classList.remove("reverse-email", "reverse-email-data");
            this.removeAttribute("data-reversed");
          }
        });

        if (element.getAttribute("data-reversed")) {
          makeInteractive(element);
        }
      });

    document
      .querySelectorAll(".deconstructed-email")
      .forEach(function (element) {
        element.addEventListener("click", function () {
          const partsData = this.getAttribute("data-parts");
          if (!partsData) return;

          let decodedEmail;
          try {
            const parts = JSON.parse(partsData);
            if (!Array.isArray(parts)) return;
            decodedEmail = parts.join("");
          } catch (error) {
            if (!(error instanceof SyntaxError || error instanceof TypeError)) {
              throw error;
            }
            console.error(
              "Could not reveal deconstructed email: invalid data-parts.",
              error,
            );
            return;
          }

          revealEmail(this, decodedEmail);
          this.classList.remove("deconstructed-email");
          this.removeAttribute("data-parts");
        });
        makeInteractive(element);
      });

    // Older markup omits the b64-email class.
    document
      .querySelectorAll(".b64-email, [data-obfuscated-email]")
      .forEach(function (element) {
        element.addEventListener("click", function () {
          const encodedEmail = this.getAttribute("data-obfuscated-email");
          if (!encodedEmail) return;

          let decodedEmail;
          try {
            decodedEmail = atob(encodedEmail);
          } catch (error) {
            if (error?.name !== "InvalidCharacterError") throw error;
            console.error(
              "Could not reveal Base64 email: invalid data-obfuscated-email.",
              error,
            );
            return;
          }

          revealEmail(this, decodedEmail);
          this.classList.remove("b64-email");
          this.removeAttribute("data-obfuscated-email");
        });
        makeInteractive(element);
      });

    const cssId = "email-obfuscation-styles";
    if (!document.getElementById(cssId)) {
      const style = document.createElement("style");
      style.id = cssId;
      style.type = "text/css";

      style.textContent = `
      .email-obfuscation-interactive {
        cursor: pointer;
        text-decoration: underline;
        color: inherit;
      }
      .email-obfuscation-revealing { opacity: 0.5; }
      .email-obfuscation-revealed { cursor: default; text-decoration: none; }
      .email-obfuscation-confirming { font-style: italic; }
      .email-obfuscation-copyable { cursor: pointer; }
      .email-obfuscation-char-visible { display: inline !important; }
      .email-obfuscation-hidden { display: none !important; }
      .email-obfuscation-clicking { opacity: 0.7; }
      .masked-email, .rot18-email, .js-concat-email, .js-interaction-email,
      .css-hidden-email, .reverse-email[data-reversed], .deconstructed-email, .b64-email {
        transition: opacity 0.15s ease-in-out;
      }
      .css-hidden-email .hidden-char { transition: display 0.3s ease-in-out; }
      .svg-email:hover { opacity: 0.8; }
      @media (prefers-reduced-motion: reduce) {
        .masked-email, .rot18-email, .js-concat-email, .js-interaction-email,
        .css-hidden-email, .reverse-email[data-reversed],
        .deconstructed-email, .b64-email, .svg-email {
          transition: none !important;
        }
      }
    `;
      document.head.appendChild(style);
    }
  },
  { once: true },
);
