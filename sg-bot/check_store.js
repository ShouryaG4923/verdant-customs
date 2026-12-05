const d = require("./data");
console.log("Keys:", Object.keys(d._data).join(", "));
console.log("Payments count:", d._data.payments.length);
console.log("Support count:", d._data.support.length);