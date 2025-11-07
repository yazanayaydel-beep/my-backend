const jwt = require('jsonwebtoken');

module.exports = (Accounts) => {
  return async (req, res, next) => {
    try {
      const token = req.header('Authorization')?.replace('Bearer ', '');

      if (!token) {
        return res.status(401).json({
          success: false,
          message: 'No token, authorization denied'
        });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const account = await Accounts.findById(decoded.id);

      if (!account) {
        return res.status(401).json({
          success: false,
          message: 'Token is not valid'
        });
      }

      delete account.password;
      req.user = account;
      req.user.isAdmin = account.role === 'admin';
      next();
    } catch (error) {
      res.status(401).json({
        success: false,
        message: 'Token is not valid'
      });
    }
  };
};
