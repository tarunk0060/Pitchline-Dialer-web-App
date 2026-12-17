'use strict';
const { DataTypes } = require('sequelize');

/** Foreign-key column definition. References are read by the initial migration to create constraints. */
function fk(table, { allowNull = true, onDelete } = {}) {
  return {
    type: DataTypes.INTEGER,
    allowNull,
    references: { model: table, key: 'id' },
    onDelete: onDelete || (allowNull ? 'SET NULL' : 'CASCADE'),
    onUpdate: 'CASCADE',
  };
}

const id = { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true };
const str = (len = 255, allowNull = true, extra = {}) => ({ type: DataTypes.STRING(len), allowNull, ...extra });
const text = (allowNull = true) => ({ type: DataTypes.TEXT, allowNull });
const json = () => ({ type: DataTypes.JSON, allowNull: true }); // MySQL forbids JSON literal defaults
const bool = (defaultValue = false) => ({ type: DataTypes.BOOLEAN, allowNull: false, defaultValue });
const int = (defaultValue = 0, allowNull = false) => ({ type: DataTypes.INTEGER, allowNull, defaultValue });
const date = (allowNull = true) => ({ type: DataTypes.DATE, allowNull });
const enumOf = (values, defaultValue, allowNull = false) => ({ type: DataTypes.ENUM(...values), allowNull, defaultValue });

module.exports = { fk, id, str, text, json, bool, int, date, enumOf, DataTypes };
